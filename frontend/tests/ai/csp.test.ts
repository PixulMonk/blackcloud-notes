import { describe, expect, it } from "vitest";
import {
  buildConnectSrc,
  injectCspMeta,
  LOOPBACK_CONNECT_SOURCES,
} from "@/lib/ai/csp";

const HTML = `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <title>BlackCloud Notes</title>
  </head>
  <body><div id="root"></div></body>
</html>`;

describe("buildConnectSrc", () => {
  it("allows self, the API origin, and loopback only", () => {
    const policy = buildConnectSrc("https://api.example.com/some/path");
    expect(policy).toBe(
      "connect-src 'self' https://api.example.com http://localhost:* http://127.0.0.1:* http://[::1]:*",
    );
  });

  it("never allows a blanket http: or https: source", () => {
    const policy = buildConnectSrc("https://api.example.com");
    expect(policy).not.toMatch(/\shttps?:(\s|$)/);
    expect(policy).not.toContain("*.");
    expect(policy).not.toMatch(/\s\*(\s|$)/);
  });

  it("lists every loopback source", () => {
    const policy = buildConnectSrc("https://api.example.com");
    for (const source of LOOPBACK_CONNECT_SOURCES) {
      expect(policy).toContain(source);
    }
  });
});

describe("injectCspMeta", () => {
  it("puts the policy first in <head>", () => {
    const out = injectCspMeta(HTML, "https://api.example.com");
    expect(out).not.toBeNull();
    const head = out!.slice(out!.indexOf("<head>"));
    expect(head.indexOf("Content-Security-Policy")).toBeLessThan(
      head.indexOf("<meta charset"),
    );
    expect(out).toContain('content="connect-src');
  });

  it("returns null instead of a policy that would block the API", () => {
    expect(injectCspMeta(HTML, undefined)).toBeNull();
    expect(injectCspMeta(HTML, "not a url")).toBeNull();
  });

  it("returns null when there is no <head> to put it in", () => {
    expect(injectCspMeta("<p>hi</p>", "https://api.example.com")).toBeNull();
  });
});
