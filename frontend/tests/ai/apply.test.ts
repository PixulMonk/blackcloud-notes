import { afterEach, describe, expect, it } from "vitest";
import { Editor, type JSONContent } from "@tiptap/core";
import { editorExtensions } from "@/lib/editor/extensions";
import {
  applyInsertBelow,
  applyReplace,
  fitToSchema,
  isStale,
  takeSnapshot,
} from "@/lib/ai/apply";
import { parseModelMarkdown, resolveScope } from "@/lib/ai/markdown";

const para = (text: string): JSONContent => ({
  type: "paragraph",
  content: [{ type: "text", text }],
});

let editor: Editor | null = null;
const make = (...paragraphs: string[]) => {
  editor = new Editor({
    extensions: editorExtensions,
    content: { type: "doc", content: paragraphs.map(para) },
  });
  return editor;
};
afterEach(() => editor?.destroy());

const texts = (e: Editor) =>
  (e.getJSON().content ?? []).map((n) =>
    ((n.content ?? []) as JSONContent[]).map((c) => c.text).join(""),
  );

describe("applyReplace", () => {
  it("replaces the whole note and undo restores it", () => {
    const e = make("one", "two");
    const snap = takeSnapshot(e, resolveScope(e), "f1");
    const { blocks } = parseModelMarkdown("# New\n\nBody");

    expect(applyReplace(e, snap, blocks)).toBe(true);
    expect(e.getJSON().content?.[0].type).toBe("heading");
    expect(texts(e)).toEqual(["New", "Body"]);

    e.commands.undo();
    expect(texts(e)).toEqual(["one", "two"]);
  });

  it("changes the document in exactly one transaction", () => {
    // History merges quick edits, so undo alone can't prove this. One
    // transaction is what guarantees one clean undo step.
    const e = make("one", "two");
    const snap = takeSnapshot(e, resolveScope(e), "f1");
    let changes = 0;
    e.on("transaction", ({ transaction }) => {
      if (transaction.docChanged) changes++;
    });

    applyReplace(e, snap, parseModelMarkdown("# New\n\nBody").blocks);
    expect(changes).toBe(1);

    changes = 0;
    e.commands.setTextSelection({ from: 1, to: 2 });
    const partial = takeSnapshot(e, resolveScope(e), "f1");
    applyReplace(e, partial, parseModelMarkdown("X").blocks);
    expect(changes).toBe(1);
  });

  it("replaces only the selected words, leaving the sentence intact", () => {
    const e = make("hello brave world");
    e.commands.setTextSelection({ from: 7, to: 12 }); // "brave"
    const snap = takeSnapshot(e, resolveScope(e), "f1");
    const { blocks } = parseModelMarkdown("**bold**");

    applyReplace(e, snap, blocks);
    expect(texts(e)).toEqual(["hello bold world"]);
    expect(e.state.doc.childCount).toBe(1); // not split into three paragraphs
    e.commands.undo();
    expect(texts(e)).toEqual(["hello brave world"]);
  });

  it("replaces a multi-paragraph selection with blocks", () => {
    const e = make("a", "b", "c");
    e.commands.setTextSelection({ from: 1, to: 6 }); // across a..b
    const snap = takeSnapshot(e, resolveScope(e), "f1");
    applyReplace(e, snap, parseModelMarkdown("X\n\nY").blocks);
    expect(texts(e).join("|")).toContain("X");
    expect(texts(e).at(-1)).toBe("c");
  });

  it("does nothing when the reply has no usable content", () => {
    const e = make("keep me");
    const snap = takeSnapshot(e, resolveScope(e), "f1");
    expect(applyReplace(e, snap, [])).toBe(false);
    expect(texts(e)).toEqual(["keep me"]);
  });
});

describe("applyInsertBelow", () => {
  it("adds after the whole note", () => {
    const e = make("one", "two");
    const snap = takeSnapshot(e, resolveScope(e), "f1");
    applyInsertBelow(e, snap, parseModelMarkdown("Summary").blocks);
    expect(texts(e)).toEqual(["one", "two", "Summary"]);
  });

  it("adds after the block the selection ends in", () => {
    const e = make("one", "two", "three");
    e.commands.setTextSelection({ from: 1, to: 3 }); // inside "one"
    const snap = takeSnapshot(e, resolveScope(e), "f1");
    applyInsertBelow(e, snap, parseModelMarkdown("Summary").blocks);
    expect(texts(e)).toEqual(["one", "Summary", "two", "three"]);
  });
});

describe("isStale", () => {
  it("is fresh until the document changes", () => {
    const e = make("hello");
    const snap = takeSnapshot(e, resolveScope(e), "f1");
    expect(isStale(e, snap, "f1")).toBe(false);
    e.commands.insertContentAt(1, "x");
    expect(isStale(e, snap, "f1")).toBe(true);
  });

  it("is stale when a different note is open, even with identical text", () => {
    const e = make("hello");
    const snap = takeSnapshot(e, resolveScope(e), "f1");
    expect(isStale(e, snap, "f2")).toBe(true);
  });

  it("is stale once the editor is gone", () => {
    const e = make("hello");
    const snap = takeSnapshot(e, resolveScope(e), "f1");
    e.destroy();
    expect(isStale(e, snap, "f1")).toBe(true);
  });
});

describe("fitToSchema", () => {
  it("passes valid content through unchanged", () => {
    const e = make("x");
    const blocks = [para("fine")];
    expect(fitToSchema(e.schema, blocks)).toBe(blocks);
  });

  it("falls back to plain paragraphs instead of throwing on invalid content", () => {
    const e = make("x");
    const bad: JSONContent[] = [
      {
        type: "bulletList",
        content: [para("not a list item")], // invalid child
      },
    ];
    const fitted = fitToSchema(e.schema, bad);
    expect(fitted).toEqual([para("not a list item")]);
  });
});

describe("resolveScope", () => {
  it("targets the whole note without a selection, and the selection with one", () => {
    const e = make("hello world");
    expect(resolveScope(e).whole).toBe(true);
    e.commands.setTextSelection({ from: 1, to: 6 });
    expect(resolveScope(e)).toMatchObject({ from: 1, to: 6, whole: false });
  });
});
