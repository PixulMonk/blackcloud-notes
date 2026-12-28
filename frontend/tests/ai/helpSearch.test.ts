import { vi } from "vitest";

import { LlmError } from "@/lib/ai/errors";
import type { LlmProvider } from "@/lib/ai/provider/types";
import { clearHelpIndex, searchHelp } from "@/lib/ai/rag/helpSearch";
import { executeTool } from "@/lib/ai/tools/execute";
import { call, makeFakeHost } from "./fakeHost";

// Three directions: deleting, passwords, and "away from everything". Help
// entries about neither point in between, far from both questions below.
const vectorFor = (text: string): number[] => {
  const t = text.toLowerCase();
  if (/weather/.test(t)) return [-1, -1, -1];
  if (/delete|trash/.test(t)) return [1, 0, 0];
  if (/password/.test(t)) return [0, 1, 0];
  return [0.3, 0.3, 0.3];
};

const makeProvider = (fail: boolean | "missing" = false) => {
  const embed = vi.fn(async (_model: string, texts: string[]) => {
    if (fail === "missing") throw new LlmError("model_not_found", 404);
    if (fail) throw new Error("ollama down");
    return texts.map((t) => vectorFor(t.replace(/^search_\w+:\s*/, "")));
  });
  return { provider: { embed } as unknown as LlmProvider, embed };
};

afterEach(() => clearHelpIndex());

describe("searchHelp", () => {
  it("should return the help entries that answer the question", async () => {
    const { provider } = makeProvider();

    const hits = await searchHelp(provider, "how do I get a deleted note back");

    const questions = hits.map((h) => h.question);
    expect(questions).toContain("What happens when I delete a note?");
    expect(hits[0].answer.length).toBeGreaterThan(0);
    expect(questions).not.toContain("Does BlackCloud work offline?");
  });

  it("should return nothing when no entry is close enough", async () => {
    const { provider } = makeProvider();

    expect(await searchHelp(provider, "weather forecast")).toEqual([]);
  });

  it("should build the index once and reuse it", async () => {
    const { provider, embed } = makeProvider();

    await searchHelp(provider, "deleted note");
    await searchHelp(provider, "password");

    // One call for the whole help index, then one per question.
    expect(embed).toHaveBeenCalledTimes(3);
  });

  it("should not keep a failed build, so the next search retries", async () => {
    const failing = makeProvider(true);
    await expect(searchHelp(failing.provider, "deleted")).rejects.toThrow();

    const working = makeProvider();
    expect(
      (await searchHelp(working.provider, "deleted note")).length,
    ).toBeGreaterThan(0);
  });
});

describe("search_help tool", () => {
  let cleanup: (() => void) | undefined;
  afterEach(() => {
    cleanup?.();
    cleanup = undefined;
  });

  const run = async (
    provider: LlmProvider,
    query: string,
    approve = vi.fn(),
  ) => {
    const fake = await makeFakeHost({ notes: [] });
    cleanup = fake.destroy;
    const outcome = await executeTool(
      {
        host: fake.host,
        provider,
        mode: "help",
        askBeforeRead: true,
        numCtx: 16384,
        signal: new AbortController().signal,
        approve,
      },
      call("search_help", { query }),
    );
    return { outcome, approve, fake };
  };

  it("should give the model the matching questions and answers", async () => {
    const { provider } = makeProvider();

    const { outcome } = await run(provider, "how do I get a deleted note back");

    expect(outcome.status).toBe("done");
    expect(outcome.text).toContain(
      "question: What happens when I delete a note?",
    );
    expect(outcome.text).toContain("answer:");
    expect(outcome.label).toMatch(/Looked up the help pages · \d+ found/);
  });

  it("should not ask for approval or read any notes", async () => {
    const { provider } = makeProvider();

    const { approve, fake } = await run(provider, "deleted note");

    expect(approve).not.toHaveBeenCalled();
    expect(fake.calls.fetchAllCiphers).not.toHaveBeenCalled();
    expect(fake.calls.fetchCipher).not.toHaveBeenCalled();
  });

  it("should tell the model when the help pages don't cover it", async () => {
    const { provider } = makeProvider();

    const { outcome } = await run(provider, "weather forecast");

    expect(outcome.status).toBe("done");
    expect(outcome.text).toContain("No help entry matched");
  });

  it("should report an error, without guessing, when embedding fails", async () => {
    const { provider } = makeProvider(true);

    const { outcome } = await run(provider, "deleted note");

    expect(outcome.status).toBe("error");
    expect(outcome.text).toContain("don't guess");
  });

  it("should say how to install the search model when it's missing", async () => {
    const { provider } = makeProvider("missing");

    const { outcome } = await run(provider, "deleted note");

    expect(outcome.status).toBe("error");
    expect(outcome.label).toContain("ollama pull nomic-embed-text");
  });
});
