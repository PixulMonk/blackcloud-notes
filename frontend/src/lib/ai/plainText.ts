import type { JSONContent } from "@tiptap/core";

const TEXT_BLOCKS = new Set(["paragraph", "heading", "codeBlock"]);

// The text of a document with its formatting removed. The pieces of a line
// (plain and bold and linked text) join with nothing between them; separate
// blocks (paragraphs, list items, table cells) are separated by a newline.
export function plainTextOf(node: JSONContent): string {
  if (typeof node.text === "string") return node.text;
  if (node.type === "hardBreak") return "\n";
  const parts = (node.content ?? []).map(plainTextOf);
  return parts.join(TEXT_BLOCKS.has(node.type ?? "") ? "" : "\n");
}
