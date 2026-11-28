import type { Editor, JSONContent } from "@tiptap/core";
import type { Node as PMNode } from "@tiptap/pm/model";

import type { Scope } from "@/lib/ai/markdown";

// What the editor looked like when the request started. Accepting a result is
// only allowed while this still matches, so an answer to an old question can
// never land on text the user has since changed.
export interface Snapshot {
  doc: PMNode;
  scope: Scope;
  fileId: string | null;
}

export function takeSnapshot(
  editor: Editor,
  scope: Scope,
  fileId: string | null,
): Snapshot {
  return { doc: editor.state.doc, scope, fileId };
}

export function isStale(
  editor: Editor,
  snapshot: Snapshot,
  currentFileId: string | null,
): boolean {
  return (
    editor.isDestroyed ||
    currentFileId !== snapshot.fileId ||
    !editor.state.doc.eq(snapshot.doc)
  );
}

// Last line of defence: make sure the blocks fit the editor's schema before
// handing them over. Anything that doesn't becomes plain paragraphs of text.
export function fitToSchema(
  editor: Editor,
  blocks: JSONContent[],
): JSONContent[] {
  try {
    for (const block of blocks) editor.schema.nodeFromJSON(block).check();
    return blocks;
  } catch {
    const text = blocks.map(textOf).join("\n").split(/\n+/).filter(Boolean);
    return text.map((line) => ({
      type: "paragraph",
      content: [{ type: "text", text: line }],
    }));
  }
}

function textOf(node: JSONContent): string {
  if (typeof node.text === "string") return node.text;
  const children = (node.content ?? []).map(textOf);
  const blockLike = node.type !== "text" && node.type !== "hardBreak";
  return children.join(blockLike ? "\n" : "");
}

// Replaces the original range in a single transaction, so one undo restores
// the previous text.
export function applyReplace(
  editor: Editor,
  snapshot: Snapshot,
  blocks: JSONContent[],
): boolean {
  const content = fitToSchema(editor, blocks);
  if (!content.length) return false;

  const { from, to, whole } = snapshot.scope;
  let payload: JSONContent[] = content;

  // A selection inside one line, answered with one paragraph, stays inline so
  // the surrounding sentence isn't split in three.
  if (!whole && content.length === 1 && content[0].type === "paragraph") {
    const $from = editor.state.doc.resolve(from);
    const $to = editor.state.doc.resolve(to);
    if ($from.parent === $to.parent && $from.parent.isTextblock) {
      payload = content[0].content ?? [];
      if (!payload.length) return false;
    }
  }

  return editor.chain().focus().insertContentAt({ from, to }, payload).run();
}

// Position just after the block the scope ends in (or the end of the note).
export function belowPosition(editor: Editor, scope: Scope): number {
  const doc = editor.state.doc;
  if (scope.whole) return doc.content.size;
  const $to = doc.resolve(scope.to);
  return $to.depth >= 1 ? $to.after(1) : doc.content.size;
}

export function applyInsertBelow(
  editor: Editor,
  snapshot: Snapshot,
  blocks: JSONContent[],
): boolean {
  const content = fitToSchema(editor, blocks);
  if (!content.length) return false;
  const pos = belowPosition(editor, snapshot.scope);
  return editor.chain().focus().insertContentAt(pos, content).run();
}
