// Turning an approved proposal into a change. Nothing here runs until the user
// has approved; everything the user was shown is captured first, and applying
// refuses if the note has moved on since.
import { getSchema, type Editor, type JSONContent } from "@tiptap/core";

import {
  applyInsertBelow,
  applyReplace,
  fitToSchema,
  isStale,
  takeSnapshot,
} from "@/lib/ai/apply";
import {
  editorMarkdown,
  readMarkdown,
  waitForNote,
  wholeScope,
} from "@/lib/ai/tools/noteAccess";
import type { NoteHost } from "@/lib/ai/tools/types";
import { editorExtensions } from "@/lib/editor/extensions";
import type { TreeNode } from "@/types/treeStore.types";

export type ApplyResult = { ok: true } | { ok: false; reason: string };

export interface PreparedEdit {
  before: string;
  after: string;
  apply: (signal: AbortSignal) => Promise<ApplyResult>;
}

const NOT_APPLIED = {
  changed:
    "The note changed after the edit was proposed, so nothing was changed.",
  open: "The note couldn't be opened, so nothing was changed.",
  failed: "The edit couldn't be applied, so nothing was changed.",
} as const;

const fail = (reason: string) => ({ ok: false as const, reason });

// Reads the note as it is now and captures what's needed to apply the edit
// later. `blocks` and `proposedMarkdown` are the already-sanitized proposal.
export async function prepareEdit(
  host: NoteHost,
  node: TreeNode,
  mode: "replace" | "append",
  blocks: JSONContent[],
  proposedMarkdown: string,
  waitMs?: number,
): Promise<PreparedEdit> {
  const fileId = node.fileId!;
  const openEditor = host.editor();
  const open =
    fileId === host.openFileId() && !!openEditor && !openEditor.isDestroyed;

  const before = open
    ? editorMarkdown(openEditor)
    : await readMarkdown(host, node);
  const after =
    mode === "append"
      ? [before, proposedMarkdown].filter(Boolean).join("\n\n")
      : proposedMarkdown;

  const snapshot = open
    ? takeSnapshot(openEditor, wholeScope(openEditor), fileId)
    : null;

  const write = (editor: Editor, snap: NonNullable<typeof snapshot>) =>
    (
      mode === "append"
        ? applyInsertBelow(editor, snap, blocks)
        : applyReplace(editor, snap, blocks)
    )
      ? ({ ok: true } as const)
      : fail(NOT_APPLIED.failed);

  const apply = async (signal: AbortSignal): Promise<ApplyResult> => {
    if (open && snapshot) {
      // Still the same note, and untouched since the user was shown it?
      if (isStale(openEditor, snapshot, host.openFileId())) {
        return fail(NOT_APPLIED.changed);
      }
      return write(openEditor, snapshot);
    }

    // Another note: save what's open (switching notes drops a pending
    // autosave), open the target, and wait until it has loaded exactly as read.
    await host.flushOpenNote();
    host.openNode(node._id);
    const waited = await waitForNote(host, fileId, before, signal, waitMs);
    if (!waited.editor) {
      return fail(
        waited.reason === "changed" ? NOT_APPLIED.changed : NOT_APPLIED.open,
      );
    }
    const editor = waited.editor;
    return write(editor, takeSnapshot(editor, wholeScope(editor), fileId));
  };

  return { before, after, apply };
}

let cachedSchema: ReturnType<typeof getSchema> | null = null;
const schema = () => (cachedSchema ??= getSchema(editorExtensions));

export type CreateResult =
  { ok: true; nodeId: string } | { ok: false; reason: string };

export async function createNote(
  host: NoteHost,
  title: string,
  folderId: string | null,
  blocks: JSONContent[],
): Promise<CreateResult> {
  const created = await host.createFile(title, folderId);
  if (!created) return fail("The note couldn't be created.");

  // Same path as any note: JSON, encrypted with the vault key, then saved.
  const doc = { type: "doc", content: fitToSchema(schema(), blocks) };
  const cipher = await host.encrypt(JSON.stringify(doc));
  const saved = await host.saveNote(created.fileId, cipher);
  return saved
    ? { ok: true, nodeId: created.nodeId }
    : fail("The note was created but its text couldn't be saved.");
}
