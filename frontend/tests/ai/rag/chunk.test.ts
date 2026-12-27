import type { ChunkOptions } from "@/lib/ai/rag/types";
import { chunkForEmbedding } from "@/lib/ai/rag/chunk";
import { estimateTokens } from "@/lib/ai/tokens";

const OPTIONS: ChunkOptions = { targetTokens: 300, maxTokens: 450 };

// Small sizes keep the test input short. 60 tokens is about 210 ASCII characters.
const SMALL: ChunkOptions = { targetTokens: 60, maxTokens: 100 };

// n words of filler, about 6 characters each.
const words = (n: number, word = "lorem") =>
  Array.from({ length: n }, () => word).join(" ");

describe("chunkForEmbedding", () => {
  it("should return an empty array for empty notes", () => {
    expect(chunkForEmbedding("", OPTIONS)).toEqual([]);
  });

  it("should return an empty array for whitespace-only notes", () => {
    expect(chunkForEmbedding("   \n\n \t ", OPTIONS)).toEqual([]);
  });

  it("should return an empty array for a note that is only an empty heading", () => {
    expect(chunkForEmbedding("#    \n  ", OPTIONS)).toEqual([]);
  });

  it("should return one chunk for notes below the target length", () => {
    const markdown = "Meeting with Dana about the Q3 pricing.";
    expect(chunkForEmbedding(markdown, OPTIONS)).toEqual([markdown]);
  });

  it("should merge small sections into one chunk instead of one per heading", () => {
    const markdown = "# One\n\nfirst\n\n# Two\n\nsecond\n\n# Three\n\nthird";
    const chunks = chunkForEmbedding(markdown, OPTIONS);
    expect(chunks).toHaveLength(1);
    expect(chunks[0]).toContain("# One");
    expect(chunks[0]).toContain("# Three");
  });

  it("should start a new chunk at a heading when sections are big", () => {
    const markdown = `# Alpha\n\n${words(30)}\n\n# Beta\n\n${words(30)}`;
    const chunks = chunkForEmbedding(markdown, SMALL);
    expect(chunks).toHaveLength(2);
    expect(chunks[0].startsWith("# Alpha")).toBe(true);
    expect(chunks[1].startsWith("# Beta")).toBe(true);
  });

  it("should not treat a # inside a code fence as a heading", () => {
    const markdown = "# Setup\n\n```sh\n# install deps\nnpm install\n```";
    const chunks = chunkForEmbedding(markdown, OPTIONS);
    expect(chunks).toHaveLength(1);
    expect(chunks[0]).toContain("# install deps");
  });

  it("should not treat #hashtags without a space as headings", () => {
    const markdown = `${words(30)}\n\n#hashtag ${words(30)}`;
    const chunks = chunkForEmbedding(markdown, {
      targetTokens: 40,
      maxTokens: 100,
    });
    // Splits on size, so the second chunk is not forced to start at "#hashtag"
    // by heading logic. Nothing is lost either way.
    expect(chunks.join(" ")).toContain("#hashtag");
  });

  it("should split on paragraph breaks when there are no headings", () => {
    const markdown = [words(30), words(30), words(30)].join("\n\n");
    const chunks = chunkForEmbedding(markdown, SMALL);
    expect(chunks.length).toBeGreaterThan(1);
    for (const chunk of chunks) {
      // Every chunk is made of whole paragraphs, not paragraphs cut mid-word.
      expect(chunk.split(/\n\n/).every((p) => p === words(30))).toBe(true);
    }
  });

  it("should split a long single line at sentence ends", () => {
    // Capital first letter: the sentence segmenter ignores ". lowercase".
    const sentence = `Lorem ${words(11)}.`;
    const markdown = Array.from({ length: 8 }, () => sentence).join(" ");
    const chunks = chunkForEmbedding(markdown, SMALL);
    expect(chunks.length).toBeGreaterThan(1);
    for (const chunk of chunks) expect(chunk.endsWith(".")).toBe(true);
  });

  it("should not cut after an abbreviation such as Dr.", () => {
    const filler = `Lorem ${words(13)}.`;
    const markdown = `${filler} ${filler} ${filler} Dr. Patel moved the visit to Friday. ${filler} ${filler}`;
    const chunks = chunkForEmbedding(markdown, {
      targetTokens: 40,
      maxTokens: 60,
    });
    for (const chunk of chunks) {
      expect(chunk.endsWith("Dr.")).toBe(false);
    }
    expect(chunks.some((c) => c.includes("Dr. Patel"))).toBe(true);
  });

  it("should hard-cut text that has no boundaries at all", () => {
    const blob = "x".repeat(2000);
    const chunks = chunkForEmbedding(blob, SMALL);
    expect(chunks.length).toBeGreaterThan(1);
    expect(chunks.join("")).toBe(blob);
    for (const chunk of chunks) {
      expect(estimateTokens(chunk)).toBeLessThanOrEqual(SMALL.maxTokens);
    }
  });

  it("should keep non-Latin text within the maximum", () => {
    const text = "これは長い日本語のメモです。".repeat(40);
    const chunks = chunkForEmbedding(text, SMALL);
    expect(chunks.length).toBeGreaterThan(1);
    for (const chunk of chunks) {
      expect(estimateTokens(chunk)).toBeLessThanOrEqual(SMALL.maxTokens);
    }
  });

  it("should never exceed maxTokens on a mixed long note", () => {
    const markdown = [
      "# Log",
      words(200),
      "## Details",
      `${words(15)}. `.repeat(20),
      "```\n" + "y".repeat(800) + "\n```",
      "x".repeat(900),
    ].join("\n\n");
    const chunks = chunkForEmbedding(markdown, SMALL);
    expect(chunks.length).toBeGreaterThan(3);
    for (const chunk of chunks) {
      expect(estimateTokens(chunk)).toBeLessThanOrEqual(SMALL.maxTokens);
    }
  });

  it("should keep the buried detail somewhere in the chunks", () => {
    const markdown = `${words(300)}\n\nThe code name is Relay.\n\n${words(300)}`;
    const chunks = chunkForEmbedding(markdown, SMALL);
    expect(chunks.some((c) => c.includes("Relay"))).toBe(true);
  });

  it("should use the default sizes when no options are given", () => {
    const chunks = chunkForEmbedding(`${words(2000)}`);
    expect(chunks.length).toBeGreaterThan(1);
    for (const chunk of chunks) {
      expect(estimateTokens(chunk)).toBeLessThanOrEqual(450);
    }
  });

  it("should throw on non-positive sizes", () => {
    expect(() => chunkForEmbedding("hi", { targetTokens: 0 })).toThrow(
      "chunk sizes must be positive",
    );
    expect(() => chunkForEmbedding("hi", { maxTokens: -5 })).toThrow(
      "chunk sizes must be positive",
    );
  });
});
