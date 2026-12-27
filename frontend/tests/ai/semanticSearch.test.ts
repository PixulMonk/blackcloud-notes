import { vi } from "vitest";

import { LlmError } from "@/lib/ai/errors";
import type { LlmProvider } from "@/lib/ai/provider/types";
import { clearNoteIndex } from "@/lib/ai/rag/noteIndex";
import { keepRelevant } from "@/lib/ai/rag/relevance";
import { makeSnippet, semanticSearch } from "@/lib/ai/rag/semanticSearch";
import { executeTool } from "@/lib/ai/tools/execute";
import { makeFakeHost, doc } from "./fakeHost";

// Topics as directions: dairy-ish text points one way, ideas the other. The
// question and the note share no words, so only meaning can connect them.
const vectorFor = (text: string): number[] => {
  const t = text.toLowerCase();
  // Points away from every note, so no note is a plausible match.
  if (/weather/.test(t)) return [-1, -1];
  if (/milk|dairy|eggs/.test(t)) return [1, 0];
  if (/idea|invention/.test(t)) return [0, 1];
  return [0.5, 0.5];
};

const makeProvider = (fail: boolean | "missing" = false) => {
  const embed = vi.fn(async (_model: string, texts: string[]) => {
    if (fail === "missing") throw new LlmError("model_not_found", 404);
    if (fail) throw new Error("ollama down");
    return texts.map((t) => vectorFor(t.replace(/^search_\w+:\s*/, "")));
  });
  return { provider: { embed } as unknown as LlmProvider, embed };
};

const notes = [
  { id: "n1", fileId: "f1", title: "Groceries", body: doc("milk", "eggs") },
  { id: "n2", fileId: "f2", title: "Ideas", body: doc("big invention") },
];

let cleanup: (() => void) | undefined;
afterEach(() => {
  cleanup?.();
  cleanup = undefined;
  clearNoteIndex();
});

async function hostWith(extra: Parameters<typeof makeFakeHost>[0]) {
  const fake = await makeFakeHost(extra);
  cleanup = fake.destroy;
  return fake.host;
}

describe("semanticSearch", () => {
  it("should find a note by meaning when no words are shared", async () => {
    const host = await hostWith({ notes });
    const { provider } = makeProvider();

    const result = await semanticSearch(host, provider, "dairy products");

    expect(result.semantic).toBe(true);
    expect(result.hits[0]).toMatchObject({ id: "n1", title: "Groceries" });
  });

  it("should give the best-matching chunk as the snippet", async () => {
    const host = await hostWith({ notes });
    const { provider } = makeProvider();

    const result = await semanticSearch(host, provider, "dairy products");

    expect(result.hits[0].snippet).toContain("milk");
    expect(result.hits[0].snippet).not.toContain("search_document");
  });

  it("should return the folder path of each hit", async () => {
    const host = await hostWith({
      folders: [{ id: "d1", title: "Home" }],
      notes: [{ ...notes[0], parentId: "d1" }, notes[1]],
    });
    const { provider } = makeProvider();

    const result = await semanticSearch(host, provider, "dairy products");

    expect(result.hits[0].path).toBe("Home");
  });

  it("should still list titles for an empty query without embedding", async () => {
    const host = await hostWith({ notes });
    const { provider, embed } = makeProvider();

    const result = await semanticSearch(host, provider, "");

    expect(result.titlesOnly).toBe(true);
    expect(result.hits.map((h) => h.title).sort()).toEqual([
      "Groceries",
      "Ideas",
    ]);
    expect(embed).not.toHaveBeenCalled();
  });

  it("should fall back to keyword search when embedding fails", async () => {
    const host = await hostWith({ notes });
    const { provider } = makeProvider(true);

    const result = await semanticSearch(host, provider, "milk");

    expect(result.semantic).toBe(false);
    expect(result.missingModel).toBe(false);
    expect(result.hits.map((h) => h.id)).toEqual(["n1"]);
  });

  it("should flag a missing embedding model when falling back", async () => {
    const host = await hostWith({ notes });
    const { provider } = makeProvider("missing");

    const result = await semanticSearch(host, provider, "milk");

    expect(result.semantic).toBe(false);
    expect(result.missingModel).toBe(true);
  });
});

describe("keepRelevant", () => {
  const hits = [
    { id: "a", score: 0.8 },
    { id: "b", score: 0.75 },
    { id: "c", score: 0.6 },
  ];

  it("should keep only results within the margin of the best", () => {
    expect(keepRelevant(hits, 0.5, 0.1).map((h) => h.id)).toEqual(["a", "b"]);
  });

  it("should always keep the best result when it is strong enough", () => {
    expect(keepRelevant(hits, 0.5, 0).map((h) => h.id)).toEqual(["a"]);
  });

  it("should return nothing when even the best result is below the floor", () => {
    expect(keepRelevant(hits, 0.9, 0.1)).toEqual([]);
  });

  it("should keep a result exactly at the floor", () => {
    expect(keepRelevant([{ id: "a", score: 0.55 }], 0.55, 0.08)).toHaveLength(
      1,
    );
  });

  it("should return nothing for no results", () => {
    expect(keepRelevant([])).toEqual([]);
  });
});

describe("semanticSearch cutoffs", () => {
  it("should return no notes for a question about nothing in the vault", async () => {
    const host = await hostWith({ notes });
    const { provider } = makeProvider();

    const result = await semanticSearch(host, provider, "weather forecast");

    expect(result.semantic).toBe(true);
    expect(result.hits).toEqual([]);
    expect(result.total).toBe(0);
  });

  it("should drop weaker notes that sit far below the best match", async () => {
    const host = await hostWith({ notes });
    const { provider } = makeProvider();

    const result = await semanticSearch(host, provider, "dairy products");

    // The ideas note is a poor match for this question, so it is left out.
    expect(result.hits.map((h) => h.id)).toEqual(["n1"]);
  });
});

describe("search_notes tool", () => {
  const call = (query: string) => ({
    name: "search_notes",
    arguments: { query },
  });

  const run = async (provider: LlmProvider, query: string) => {
    const host = await hostWith({ notes });
    return executeTool(
      {
        host,
        provider,
        mode: "all",
        askBeforeRead: false,
        numCtx: 16384,
        signal: new AbortController().signal,
        approve: async () => true,
      },
      call(query),
    );
  };

  it("should return semantic matches to the model", async () => {
    const { provider } = makeProvider();

    const outcome = await run(provider, "dairy products");

    expect(outcome.status).toBe("done");
    expect(outcome.text).toContain("id: n1");
    expect(outcome.label).not.toContain("keyword");
    expect(outcome.text).toContain("snippet: ");
    expect(outcome.text).toContain("milk");
  });

  it("should tell the model when no note is relevant", async () => {
    const { provider } = makeProvider();

    const outcome = await run(provider, "weather forecast");

    expect(outcome.status).toBe("done");
    expect(outcome.text).toBe("No notes matched.");
  });

  it("should say in the label when it used keyword search", async () => {
    const { provider } = makeProvider(true);

    const outcome = await run(provider, "milk");

    expect(outcome.status).toBe("done");
    expect(outcome.label).toContain("(keyword)");
    expect(outcome.label).not.toContain("ollama pull");
  });

  it("should say how to install the search model when it's missing", async () => {
    const { provider } = makeProvider("missing");

    const outcome = await run(provider, "milk");

    expect(outcome.status).toBe("done");
    expect(outcome.label).toContain("ollama pull nomic-embed-text");
  });
});

describe("makeSnippet", () => {
  it("should collapse whitespace and leave short text alone", () => {
    expect(makeSnippet("  milk\n\n  eggs ")).toBe("milk eggs");
  });

  it("should cut long text and mark the cut", () => {
    const snippet = makeSnippet("word ".repeat(200));

    expect(snippet.length).toBeLessThanOrEqual(301);
    expect(snippet.endsWith("…")).toBe(true);
  });

  it("should be empty when there is no chunk", () => {
    expect(makeSnippet(undefined)).toBe("");
  });
});
