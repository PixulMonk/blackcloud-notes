import type { JSONContent } from "@tiptap/core";
import type { Editor } from "@tiptap/core";

import { markdownToJson } from "@/lib/import/markdownToJson";
import { jsonToMarkdown } from "@/lib/renderer/jsonToMarkdown";
import { sanitizeDoc, type SanitizeResult } from "@/lib/ai/sanitize";

export interface Scope {
  from: number;
  to: number;
  // True when no text was selected and the whole note is the target.
  whole: boolean;
}

export function resolveScope(editor: Editor): Scope {
  const { from, to, empty } = editor.state.selection;
  if (!empty && from !== to) return { from, to, whole: false };
  return { from: 0, to: editor.state.doc.content.size, whole: true };
}

export function scopeToJson(editor: Editor, scope: Scope): JSONContent {
  const doc = editor.state.doc;
  return scope.whole ? doc.toJSON() : doc.cut(scope.from, scope.to).toJSON();
}

export const scopeToMarkdown = (editor: Editor, scope: Scope): string =>
  jsonToMarkdown(scopeToJson(editor, scope)).trim();

export { jsonToMarkdown };

export interface ParsedReply extends SanitizeResult {
  // The sanitized result written back out as Markdown, so it can be compared
  // with the original on equal terms.
  markdown: string;
}

// Markdown from a model -> safe editor content.
export function parseModelMarkdown(markdown: string): ParsedReply {
  const sanitized = sanitizeDoc(markdownToJson(markdown));
  const markdownOut = sanitized.blocks.length
    ? jsonToMarkdown({ type: "doc", content: sanitized.blocks }).trim()
    : "";
  return { ...sanitized, markdown: markdownOut };
}
