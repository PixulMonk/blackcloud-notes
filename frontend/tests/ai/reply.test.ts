import { describe, expect, it } from "vitest";
import { cleanReply, splitThinking, unwrapFence } from "@/lib/ai/reply";

describe("splitThinking", () => {
  it("separates a complete think block from the answer", () => {
    expect(splitThinking("<think>let me see</think>The answer.", true)).toEqual(
      {
        content: "The answer.",
        thinking: "let me see",
        inThinking: false,
      },
    );
  });

  it("supports <thinking> and mixed case", () => {
    const out = splitThinking("<THINKING>a</Thinking>B", true);
    expect(out).toMatchObject({ content: "B", thinking: "a" });
  });

  it("hides an unfinished think block while streaming", () => {
    const out = splitThinking("Intro <think>still reasoning");
    expect(out.content).toBe("Intro ");
    expect(out.thinking).toBe("still reasoning");
    expect(out.inThinking).toBe(true);
  });

  it("treats text before a lone </think> as reasoning", () => {
    expect(splitThinking("reasoning here</think>Answer", true)).toMatchObject({
      content: "Answer",
      thinking: "reasoning here",
    });
  });

  it("handles several blocks", () => {
    const out = splitThinking("<think>a</think>X<think>b</think>Y", true);
    expect(out.content).toBe("XY");
    expect(out.thinking).toBe("ab");
  });

  it("holds back a tag that has only partly arrived, but not at the end", () => {
    expect(splitThinking("Hello <thi").content).toBe("Hello ");
    expect(splitThinking("Hello </thin").content).toBe("Hello ");
    expect(splitThinking("a < b", false).content).toBe("a < b");
    expect(splitThinking("Hello <", false).content).toBe("Hello ");
    // Once the stream is over, a trailing "<" is real text.
    expect(splitThinking("Hello <", true).content).toBe("Hello <");
  });

  it("leaves ordinary text and angle brackets alone", () => {
    const text = "Use a <div> and 3 < 5 > 2";
    expect(splitThinking(text, true).content).toBe(text);
  });

  it("terminates on pathological input", () => {
    const evil = "</think>".repeat(5000) + "<think>".repeat(5000);
    expect(() => splitThinking(evil, true)).not.toThrow();
  });
});

describe("unwrapFence", () => {
  it("removes a fence wrapped around the whole reply", () => {
    expect(unwrapFence("```markdown\n# Hi\n\ntext\n```")).toBe("# Hi\n\ntext");
    expect(unwrapFence("```\nplain\n```")).toBe("plain");
  });

  it("keeps real code blocks inside a reply", () => {
    const text = "Intro\n\n```js\nconst a = 1;\n```";
    expect(unwrapFence(text)).toBe(text);
  });

  it("doesn't unwrap when the content contains its own fences", () => {
    const text = "```markdown\n```js\nx\n```\n```";
    expect(unwrapFence(text)).toBe(text);
  });
});

describe("cleanReply", () => {
  it("merges the model's thinking field with inline thinking", () => {
    const out = cleanReply("<think>inline</think>Answer", "from field", true);
    expect(out).toMatchObject({
      content: "Answer",
      thinking: "from field\n\ninline",
    });
  });

  it("only unwraps fences and trims once the reply is final", () => {
    expect(cleanReply("```md\nhi\n```", "", false).content).toBe(
      "```md\nhi\n```",
    );
    expect(cleanReply("```md\nhi\n```", "", true).content).toBe("hi");
  });
});
