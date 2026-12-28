import { afterEach, describe, expect, it, vi } from "vitest";
import {
  diagnoseConnection,
  type DiagnoseEnvironment,
} from "@/lib/ai/provider/ollama";
import { describeDiagnosis } from "@/lib/ai/diagnosticCopy";
import { jsonResponse } from "./helpers";

const PROD: DiagnoseEnvironment = {
  pageOrigin: "https://app.blackcloudhq.com",
  cspEnforced: true,
};
const DEV: DiagnoseEnvironment = {
  pageOrigin: "http://localhost:5173",
  cspEnforced: false,
};

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

// Models how browsers behave: a normal fetch to a server that doesn't allow
// our origin rejects (CORS), while a no-cors fetch still resolves (opaque).
function stubFetch(behavior: {
  cors: () => Response | Promise<Response>;
  noCors?: () => Response | Promise<Response>;
}) {
  const fn = vi.fn(async (_url: unknown, init?: RequestInit) => {
    if (init?.mode === "no-cors") {
      if (!behavior.noCors) throw new TypeError("Failed to fetch");
      return behavior.noCors();
    }
    return behavior.cors();
  });
  vi.stubGlobal("fetch", fn);
  return fn;
}

const networkError = () => {
  throw new TypeError("Failed to fetch");
};

describe("diagnoseConnection", () => {
  it("ok: returns the version", async () => {
    stubFetch({ cors: () => jsonResponse({ version: "0.12.3" }) });
    expect(await diagnoseConnection("http://localhost:11434", DEV)).toEqual({
      status: "ok",
      version: "0.12.3",
      outdated: false,
    });
  });

  it("ok: flags a version older than the tested minimum", async () => {
    stubFetch({ cors: () => jsonResponse({ version: "0.5.1" }) });
    const result = await diagnoseConnection("http://localhost:11434", DEV);
    expect(result).toMatchObject({ status: "ok", outdated: true });
  });

  it("ok: handles pre-release version strings", async () => {
    stubFetch({ cors: () => jsonResponse({ version: "0.9.0-rc1" }) });
    const result = await diagnoseConnection("http://localhost:11434", DEV);
    expect(result).toMatchObject({ status: "ok", outdated: false });
  });

  it("invalid_url", async () => {
    const fetchMock = stubFetch({ cors: networkError });
    expect(await diagnoseConnection("localhost 11434", DEV)).toEqual({
      status: "invalid_url",
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("blocked_by_csp: non-loopback when the page policy is loopback-only", async () => {
    const fetchMock = stubFetch({ cors: networkError });
    expect(await diagnoseConnection("http://192.168.1.20:11434", PROD)).toEqual(
      { status: "blocked_by_csp" },
    );
    // Don't even try: the browser would block it and we'd learn nothing.
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("blocked_by_csp: loopback is never blocked by our own policy", async () => {
    stubFetch({ cors: () => jsonResponse({ version: "0.9.0" }) });
    const result = await diagnoseConnection("http://127.0.0.1:11434", PROD);
    expect(result.status).toBe("ok");
  });

  it("blocked_by_csp: detects a violation event for an unrecognised policy", async () => {
    stubFetch({
      cors: () => {
        const event = new Event("securitypolicyviolation") as Event & {
          blockedURI: string;
        };
        Object.defineProperty(event, "blockedURI", {
          value: "http://localhost:11434/api/version",
        });
        document.dispatchEvent(event);
        throw new TypeError("Failed to fetch");
      },
    });
    expect(await diagnoseConnection("http://localhost:11434", DEV)).toEqual({
      status: "blocked_by_csp",
    });
  });

  it("mixed_content: https page, plain-http non-loopback server", async () => {
    const fetchMock = stubFetch({ cors: networkError });
    const env = { ...PROD, cspEnforced: false };
    expect(await diagnoseConnection("http://192.168.1.20:11434", env)).toEqual({
      status: "mixed_content",
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("cors: server answers a no-cors probe but rejects the normal request", async () => {
    stubFetch({
      cors: networkError,
      // A real no-cors response is opaque; only "it resolved" matters here.
      noCors: () => new Response(null),
    });
    expect(await diagnoseConnection("http://localhost:11434", PROD)).toEqual({
      status: "cors",
      pageOrigin: "https://app.blackcloudhq.com",
    });
  });

  it("blocked_by_browser: nothing answers and the network permission is denied", async () => {
    stubFetch({ cors: networkError });
    vi.stubGlobal("navigator", {
      permissions: {
        query: vi.fn(async ({ name }: { name: string }) => {
          if (name === "local-network-access") return { state: "denied" };
          throw new TypeError("unknown permission");
        }),
      },
    });
    expect(await diagnoseConnection("http://localhost:11434", DEV)).toEqual({
      status: "blocked_by_browser",
    });
  });

  it("unreachable: nothing answers and no permission is denied", async () => {
    stubFetch({ cors: networkError });
    vi.stubGlobal("navigator", {
      permissions: { query: vi.fn(async () => ({ state: "prompt" })) },
    });
    expect(await diagnoseConnection("http://localhost:11434", DEV)).toEqual({
      status: "unreachable",
    });
  });

  it("unreachable: still works when the Permissions API is missing", async () => {
    stubFetch({ cors: networkError });
    vi.stubGlobal("navigator", {});
    expect(await diagnoseConnection("http://localhost:11434", DEV)).toEqual({
      status: "unreachable",
    });
  });

  it("not_ollama: something else answers on that port", async () => {
    stubFetch({ cors: () => new Response("<html>", { status: 200 }) });
    expect(await diagnoseConnection("http://localhost:11434", DEV)).toEqual({
      status: "not_ollama",
    });
    stubFetch({ cors: () => new Response("nope", { status: 404 }) });
    expect(await diagnoseConnection("http://localhost:11434", DEV)).toEqual({
      status: "not_ollama",
    });
  });

  it("probes without credentials and removes its violation listener", async () => {
    const fetchMock = stubFetch({
      cors: () => jsonResponse({ version: "0.12.0" }),
    });
    const remove = vi.spyOn(document, "removeEventListener");
    await diagnoseConnection("http://localhost:11434", DEV);
    expect(fetchMock.mock.calls[0][1]?.credentials).toBe("omit");
    expect(remove).toHaveBeenCalledWith(
      "securitypolicyviolation",
      expect.any(Function),
    );
  });
});

describe("describeDiagnosis", () => {
  it("has distinct, specific copy for every failure", () => {
    const statuses = [
      "invalid_url",
      "blocked_by_csp",
      "mixed_content",
      "cors",
      "blocked_by_browser",
      "not_ollama",
      "unreachable",
    ] as const;
    const titles = statuses.map(
      (status) =>
        describeDiagnosis({ status, pageOrigin: "https://x.test" }).title,
    );
    expect(new Set(titles).size).toBe(statuses.length);
  });

  it("tells the user the exact origin to allow for CORS", () => {
    const message = describeDiagnosis({
      status: "cors",
      pageOrigin: "https://app.blackcloudhq.com",
    });
    expect(message.detail).toContain("https://app.blackcloudhq.com");
    expect(message.detail).toContain("OLLAMA_ORIGINS");
  });

  it("does not use the term 'zero-knowledge'", () => {
    for (const status of [
      "ok",
      "invalid_url",
      "blocked_by_csp",
      "mixed_content",
      "cors",
      "blocked_by_browser",
      "not_ollama",
      "unreachable",
    ] as const) {
      const { title, detail } = describeDiagnosis({ status, version: "1" });
      expect(`${title} ${detail}`.toLowerCase()).not.toContain(
        "zero-knowledge",
      );
    }
  });
});
