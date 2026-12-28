import { describe, expect, it } from "vitest";
import {
  budgetFor,
  chunkMarkdown,
  chunkTokenLimit,
  estimateTokens,
} from "@/lib/ai/tokens";

describe("estimateTokens", () => {
  it("is zero for empty text and grows with length", () => {
    expect(estimateTokens("")).toBe(0);
    expect(estimateTokens("a".repeat(350))).toBe(100);
  });

  it("counts non-Latin text as roughly a token per character", () => {
    expect(estimateTokens("日本語のテキスト")).toBe(8);
    expect(estimateTokens("😀😀")).toBeGreaterThanOrEqual(2);
  });

  it("is deliberately higher than the common 4-chars-per-token rule", () => {
    const text = "The quick brown fox jumps over the lazy dog. ".repeat(40);
    expect(estimateTokens(text)).toBeGreaterThan(text.length / 4);
  });
});

describe("budgetFor", () => {
  it("summarize fits small notes", () => {
    expect(budgetFor("summarize", "short note", 8192)).toMatchObject({
      level: "ok",
      parts: 1,
    });
  });

  it("summarize switches to chunking instead of failing", () => {
    const text = "word ".repeat(20_000);
    const budget = budgetFor("summarize", text, 4096);
    expect(budget.level).toBe("chunked");
    expect(budget.parts).toBeGreaterThan(1);
  });

  it("rewrite warns near the limit and blocks over it", () => {
    const at = (n: number) => "a".repeat(Math.floor(n * 3.5));
    expect(budgetFor("rewrite", at(500), 8192).level).toBe("ok");
    // 2.5x + 600 overhead is just under the limit, but over 80% of it.
    expect(budgetFor("rewrite", at(2800), 8192).level).toBe("warn");
    expect(budgetFor("rewrite", at(4000), 8192).level).toBe("over");
  });
});

describe("chunkMarkdown", () => {
  const limit = 60;

  it("returns one chunk when everything fits", () => {
    expect(chunkMarkdown("# A\n\nsmall", 1000)).toEqual(["# A\n\nsmall"]);
  });

  it("never exceeds the limit and loses no text", () => {
    const paragraphs = Array.from(
      { length: 40 },
      (_, i) => `Paragraph number ${i} has some words.`,
    );
    const md = paragraphs.join("\n\n");
    const chunks = chunkMarkdown(md, limit);
    expect(chunks.length).toBeGreaterThan(1);
    for (const chunk of chunks)
      expect(estimateTokens(chunk)).toBeLessThanOrEqual(limit);
    const rejoined = chunks.join("\n\n");
    for (const p of paragraphs) expect(rejoined).toContain(p);
  });

  it("starts a new chunk at a heading once the current one is half full", () => {
    const md = [
      // ~26 tokens: past half of the 40-token limit, but not over it.
      "Intro line that is fairly long and wordy, written to fill up quite a bit of the space.",
      "# Section Two",
      "Body of section two.",
    ].join("\n\n");
    const chunks = chunkMarkdown(md, 40);
    expect(chunks.some((c) => c.startsWith("# Section Two"))).toBe(true);
  });

  it("keeps a code fence together, blank lines and all", () => {
    const fence = "```js\nconst a = 1;\n\nconst b = 2;\n```";
    const md = `Before text here.\n\n${fence}\n\nAfter text here.`;
    const chunks = chunkMarkdown(md, 200);
    expect(chunks.join("\n\n")).toContain(fence);
  });

  it("splits a single enormous line instead of looping forever", () => {
    const chunks = chunkMarkdown("x".repeat(5000), 100);
    expect(chunks.length).toBeGreaterThan(1);
    expect(chunks.join("").length).toBe(5000);
  });

  it("returns nothing for empty input", () => {
    expect(chunkMarkdown("", 100)).toEqual([]);
  });
});

describe("chunkTokenLimit", () => {
  it("scales with context size and has a floor", () => {
    expect(chunkTokenLimit(8192)).toBeGreaterThan(chunkTokenLimit(4096));
    expect(chunkTokenLimit(100)).toBe(400);
  });
});
