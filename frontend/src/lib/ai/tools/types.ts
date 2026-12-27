import type { Editor } from "@tiptap/core";

import type { LlmProvider } from "@/lib/ai/provider/types";
import type { TreeNode } from "@/types/treeStore.types";

// What the user is asked to approve. Everything here is shown as plain text.
export interface ApprovalDraft {
  kind: "read" | "search" | "edit" | "create";
  title: string;
  // The model's own one-line explanation. Untrusted: shown, never acted on.
  summary?: string;
  location?: string;
  before?: string;
  after?: string;
  notices?: string[];
}

export interface ApprovalRequest extends ApprovalDraft {
  id: string;
}

export interface ToolOutcome {
  // What the model is told.
  text: string;
  // What the user sees in the chat.
  label: string;
  status: "done" | "denied" | "error";
  openNodeId?: string;
}

// Everything the tools need from the app, behind one interface so the logic
// can be tested without the real stores, network, or editor.
export interface NoteHost {
  // Active (not archived or deleted) notes and folders, titles decrypted.
  tree(): TreeNode[];
  openFileId(): string | null;
  editor(): Editor | null;
  fetchCipher(fileId: string): Promise<string | null>;
  fetchAllCiphers(): Promise<Array<{ fileId: string; cipher: string }> | null>;
  decrypt(cipher: string): Promise<string>;
  encrypt(plain: string): Promise<string>;
  createFile(
    title: string,
    parentId: string | null,
  ): Promise<{ nodeId: string; fileId: string } | null>;
  saveNote(fileId: string, cipher: string): Promise<boolean>;
  openNode(nodeId: string): void;
  // Saves the open note now, so switching away can't lose a pending edit.
  flushOpenNote(): Promise<void>;
}

export interface ToolContext {
  host: NoteHost;
  // Used by search_notes to embed the question and the notes.
  provider: LlmProvider;
  askBeforeRead: boolean;
  numCtx: number;
  signal: AbortSignal;
  approve: (draft: ApprovalDraft) => Promise<boolean>;
  // How long to wait for another note to open before giving up.
  waitMs?: number;
}
