import type { Editor, JSONContent } from "@tiptap/core";

import { jsonToMarkdown } from "@/lib/renderer/jsonToMarkdown";
import { flattenNode } from "@/lib/tree/treeHelpers";
import { plainTextOf } from "@/lib/ai/plainText";
import { estimateTokens } from "@/lib/ai/tokens";
import type { NoteHost } from "@/lib/ai/tools/types";
import type { TreeNode } from "@/types/treeStore.types";

export interface FileEntry {
  node: TreeNode;
  // Folder names leading to the note, e.g. "Work / Projects".
  path: string;
}

const MAX_SEARCHED_NOTES = 400;
const MAX_RESULTS = 8;
const MAX_LISTED = 50;

export function listFiles(host: NoteHost): FileEntry[] {
  const out: FileEntry[] = [];
  const walk = (nodes: TreeNode[], trail: string[]) => {
    for (const node of nodes) {
      if (node.isArchived || node.isDeleted) continue;
      if (node.type === "file" && node.fileId) {
        out.push({ node, path: trail.join(" / ") });
      } else if (node.type === "folder") {
        walk(node.children ?? [], [...trail, node.title]);
      }
    }
  };
  walk(host.tree(), []);
  return out;
}

export function findFile(host: NoteHost, id: string): FileEntry | null {
  return listFiles(host).find((f) => f.node._id === id) ?? null;
}

export function findFolder(host: NoteHost, id: string): TreeNode | null {
  const folders = host.tree().flatMap(flattenNode);
  return (
    folders.find(
      (n) =>
        n._id === id && n.type === "folder" && !n.isArchived && !n.isDeleted,
    ) ?? null
  );
}

export const wholeScope = (editor: Editor) => ({
  from: 0,
  to: editor.state.doc.content.size,
  whole: true,
});

export const editorMarkdown = (editor: Editor): string =>
  jsonToMarkdown(editor.state.doc.toJSON()).trim();

const isOpen = (host: NoteHost, fileId?: string): boolean => {
  const editor = host.editor();
  return (
    !!fileId && fileId === host.openFileId() && !!editor && !editor.isDestroyed
  );
};

type CipherSource = (fileId: string) => Promise<string | null>;

async function storedJson(
  host: NoteHost,
  fileId: string,
  cipherFor?: CipherSource,
): Promise<JSONContent | null> {
  const cipher = await (cipherFor
    ? cipherFor(fileId)
    : host.fetchCipher(fileId));
  if (!cipher) return null; // an empty, never-written note
  return JSON.parse(await host.decrypt(cipher)) as JSONContent;
}

// The note as Markdown. The open note is read from the editor, because it can
// be ahead of what has been saved. Pass `cipherFor` to read notes from
// ciphertext that was already fetched (one request for the whole vault)
// instead of one request per note.
export async function readMarkdown(
  host: NoteHost,
  node: TreeNode,
  cipherFor?: CipherSource,
): Promise<string> {
  if (isOpen(host, node.fileId)) return editorMarkdown(host.editor()!);
  if (!node.fileId) return "";
  const json = await storedJson(host, node.fileId, cipherFor);
  return json ? jsonToMarkdown(json).trim() : "";
}

export interface SearchHit {
  id: string;
  title: string;
  path: string;
  snippet: string;
}

export interface SearchResult {
  hits: SearchHit[];
  total: number;
  // Content search could not run (e.g. the notes failed to load).
  titlesOnly: boolean;
}

const collapse = (s: string) => s.replace(/\s+/g, " ").trim();

function snippetAround(text: string, lower: string, term: string): string {
  const at = lower.indexOf(term);
  if (at < 0) return "";
  const start = Math.max(0, at - 70);
  const end = Math.min(text.length, at + term.length + 90);
  return `${start > 0 ? "…" : ""}${collapse(text.slice(start, end))}${end < text.length ? "…" : ""}`;
}

export async function searchNotes(
  host: NoteHost,
  query: string,
): Promise<SearchResult> {
  const files = listFiles(host);
  const terms = query.toLowerCase().split(/\s+/).filter(Boolean);

  if (!terms.length) {
    return {
      hits: files.slice(0, MAX_LISTED).map(({ node, path }) => ({
        id: node._id,
        title: node.title,
        path,
        snippet: "",
      })),
      total: files.length,
      titlesOnly: true,
    };
  }

  const ciphers = await host.fetchAllCiphers();
  const byFile = new Map(ciphers?.map((c) => [c.fileId, c.cipher]));

  const scored: Array<SearchHit & { score: number }> = [];
  await Promise.all(
    files.slice(0, MAX_SEARCHED_NOTES).map(async ({ node, path }) => {
      let text = "";
      try {
        if (isOpen(host, node.fileId)) {
          text = plainTextOf(host.editor()!.state.doc.toJSON());
        } else {
          const cipher = node.fileId ? byFile.get(node.fileId) : undefined;
          if (cipher)
            text = plainTextOf(JSON.parse(await host.decrypt(cipher)));
        }
      } catch {
        // A note that can't be read is searched by title only.
      }

      const title = node.title.toLowerCase();
      const lower = text.toLowerCase();
      if (!terms.every((t) => title.includes(t) || lower.includes(t))) return;

      let score = 0;
      for (const t of terms) {
        if (title.includes(t)) score += 5;
        score += Math.min(lower.split(t).length - 1, 5);
      }
      const firstInText = terms.find((t) => lower.includes(t));
      scored.push({
        id: node._id,
        title: node.title,
        path,
        snippet: firstInText ? snippetAround(text, lower, firstInText) : "",
        score,
      });
    }),
  );

  scored.sort((a, b) => b.score - a.score);
  return {
    hits: scored.slice(0, MAX_RESULTS).map(({ id, title, path, snippet }) => ({
      id,
      title,
      path,
      snippet,
    })),
    total: scored.length,
    titlesOnly: ciphers === null,
  };
}

// Cuts text to roughly `maxTokens`, and says so.
export function truncateForModel(text: string, maxTokens: number): string {
  if (estimateTokens(text) <= maxTokens) return text;
  const maxChars = Math.max(500, Math.floor(maxTokens * 3.5));
  return `${text.slice(0, maxChars)}\n\n[The rest of this note was left out because it is too long.]`;
}

const POLL_MS = 50;
const WAIT_MS = 8000;

export type WaitResult =
  | { editor: Editor }
  | { editor: null; reason: "timeout" | "changed" | "aborted" };

// After opening a note, waits until the editor has finished loading exactly
// what we read earlier. Matching the text proves both that the right note is
// loaded and that it hasn't changed since the user was shown the proposal.
export async function waitForNote(
  host: NoteHost,
  fileId: string,
  expectedMarkdown: string,
  signal: AbortSignal,
  timeoutMs = WAIT_MS,
): Promise<WaitResult> {
  const deadline = Date.now() + timeoutMs;
  let sawDifferent = false;

  while (Date.now() < deadline) {
    if (signal.aborted) return { editor: null, reason: "aborted" };
    const editor = host.editor();
    if (isOpen(host, fileId) && editor) {
      if (editorMarkdown(editor) === expectedMarkdown) return { editor };
      sawDifferent = true;
    }
    await new Promise((resolve) => setTimeout(resolve, POLL_MS));
  }
  return { editor: null, reason: sawDifferent ? "changed" : "timeout" };
}
