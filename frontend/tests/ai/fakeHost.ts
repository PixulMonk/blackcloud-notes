import { Editor, type JSONContent } from "@tiptap/core";
import { vi } from "vitest";

import { decryptAESGCM, encryptAESGCM } from "@/lib/crypto/aes";
import { editorExtensions } from "@/lib/editor/extensions";
import { jsonToMarkdown } from "@/lib/renderer/jsonToMarkdown";
import type { NoteHost } from "@/lib/ai/tools/types";
import type {
  ChatChunk,
  ChatRequest,
  LlmProvider,
  ToolCall,
} from "@/lib/ai/provider/types";
import type { TreeNode } from "@/types/treeStore.types";

export const DEK = new Uint8Array(32).fill(5);

export const para = (text: string): JSONContent => ({
  type: "paragraph",
  content: [{ type: "text", text }],
});
export const doc = (...texts: string[]): JSONContent => ({
  type: "doc",
  content: texts.map(para),
});

export interface SeedNote {
  id: string; // tree node id
  fileId: string;
  title: string;
  body: JSONContent;
  parentId?: string;
  archived?: boolean;
  deleted?: boolean;
}
export interface SeedFolder {
  id: string;
  title: string;
}

export interface FakeHostOptions {
  notes: SeedNote[];
  folders?: SeedFolder[];
  // Which note starts open (by file id).
  open?: string;
  // Simulates the editor taking a moment to load a newly opened note.
  loadDelayMs?: number;
  // Lets a test change what "loads" for a note, e.g. to simulate it having
  // been edited since it was read.
  loadOverride?: (fileId: string) => JSONContent | undefined;
  failFetch?: boolean;
  failCreate?: boolean;
  failSave?: boolean;
}

export async function makeFakeHost(opts: FakeHostOptions) {
  const ciphers = new Map<string, string>();
  for (const note of opts.notes) {
    ciphers.set(
      note.fileId,
      await encryptAESGCM(JSON.stringify(note.body), DEK),
    );
  }

  const files: TreeNode[] = opts.notes.map((n) => ({
    _id: n.id,
    userId: "u",
    type: "file" as const,
    position: 0,
    title: n.title,
    fileId: n.fileId,
    parentId: n.parentId ?? null,
    isArchived: n.archived,
    isDeleted: n.deleted,
  }));
  const folders: TreeNode[] = (opts.folders ?? []).map((f) => ({
    _id: f.id,
    userId: "u",
    type: "folder" as const,
    position: 0,
    title: f.title,
    parentId: null,
    children: files.filter((n) => n.parentId === f.id),
  }));
  const topLevel = files.filter((n) => !n.parentId);
  const treeRef = { current: [...folders, ...topLevel] as TreeNode[] };

  let editor: Editor | null = null;
  let openFileId: string | null = null;
  const editors: Editor[] = [];

  const mountEditor = (fileId: string, content: JSONContent) => {
    editor?.destroy();
    editor = new Editor({ extensions: editorExtensions, content });
    editors.push(editor);
    openFileId = fileId;
  };
  if (opts.open) {
    const seed = opts.notes.find((n) => n.fileId === opts.open)!;
    mountEditor(seed.fileId, seed.body);
  }

  const calls = {
    flush: vi.fn(),
    open: vi.fn(),
    createFile: vi.fn(),
    saveNote: vi.fn(),
    fetchCipher: vi.fn(),
    fetchAllCiphers: vi.fn(),
  };
  const order: string[] = [];

  const host: NoteHost = {
    tree: () => treeRef.current,
    openFileId: () => openFileId,
    editor: () => editor,

    async fetchCipher(fileId) {
      calls.fetchCipher(fileId);
      if (opts.failFetch) throw new Error("offline");
      return ciphers.get(fileId) ?? null;
    },
    async fetchAllCiphers() {
      calls.fetchAllCiphers();
      if (opts.failFetch) return null;
      return [...ciphers].map(([fileId, cipher]) => ({ fileId, cipher }));
    },
    decrypt: (cipher) => decryptAESGCM(cipher, DEK),
    encrypt: (plain) => encryptAESGCM(plain, DEK),

    async createFile(title, parentId) {
      calls.createFile(title, parentId);
      if (opts.failCreate) return null;
      const n = calls.createFile.mock.calls.length;
      const node: TreeNode = {
        _id: `new-node-${n}`,
        userId: "u",
        type: "file",
        position: 0,
        title,
        fileId: `new-file-${n}`,
        parentId,
      };
      treeRef.current = [...treeRef.current, node];
      return { nodeId: node._id, fileId: node.fileId! };
    },
    async saveNote(fileId, cipher) {
      calls.saveNote(fileId, cipher);
      if (opts.failSave) return false;
      ciphers.set(fileId, cipher);
      return true;
    },

    openNode(nodeId) {
      order.push("open");
      calls.open(nodeId);
      const node = treeRef.current
        .flatMap((n) => [n, ...(n.children ?? [])])
        .find((n) => n._id === nodeId);
      if (!node?.fileId) return;
      const fileId = node.fileId;
      // Selecting a note unloads the previous one straight away.
      editor?.destroy();
      editor = null;
      openFileId = fileId;
      setTimeout(async () => {
        const override = opts.loadOverride?.(fileId);
        const cipher = ciphers.get(fileId);
        const content =
          override ??
          (cipher
            ? (JSON.parse(await decryptAESGCM(cipher, DEK)) as JSONContent)
            : doc());
        // The user may have moved on while it was loading.
        if (openFileId === fileId) mountEditor(fileId, content);
      }, opts.loadDelayMs ?? 20);
    },

    async flushOpenNote() {
      order.push("flush");
      calls.flush();
      if (editor && openFileId) {
        ciphers.set(
          openFileId,
          await encryptAESGCM(JSON.stringify(editor.getJSON()), DEK),
        );
      }
    },
  };

  return {
    host,
    calls,
    order,
    ciphers,
    editors,
    currentEditor: () => editor,
    markdownOf: (e: Editor | null) =>
      e ? jsonToMarkdown(e.state.doc.toJSON()).trim() : null,
    storedMarkdown: async (fileId: string) => {
      const cipher = ciphers.get(fileId);
      return cipher
        ? jsonToMarkdown(JSON.parse(await decryptAESGCM(cipher, DEK))).trim()
        : "";
    },
    destroy: () => editors.forEach((e) => !e.isDestroyed && e.destroy()),
  };
}

// ---------------------------------------------------------------------------
// A model that follows a script: each call to chat() plays the next step.
// ---------------------------------------------------------------------------
export interface Step {
  content?: string;
  thinking?: string;
  toolCalls?: ToolCall[];
}

export function scriptedProvider(
  steps: Array<Step | ((req: ChatRequest) => Step)>,
  options: { repeatLast?: boolean } = {},
) {
  const requests: ChatRequest[] = [];
  const provider: LlmProvider = {
    async listModels() {
      return [];
    },
    async showModel() {
      return { capabilities: ["tools"] };
    },
    async embed() {
      return [];
    },
    async *chat(req): AsyncGenerator<ChatChunk> {
      requests.push({ ...req, messages: [...req.messages] });
      if (req.signal?.aborted) throw new DOMException("x", "AbortError");
      const raw =
        steps[Math.min(requests.length - 1, steps.length - 1)] ?? ({} as Step);
      if (requests.length > steps.length && !options.repeatLast) {
        throw new Error("script exhausted");
      }
      const step = typeof raw === "function" ? raw(req) : raw;
      if (step.thinking) {
        yield { content: "", thinking: step.thinking, done: false };
      }
      if (step.content) yield { content: step.content, done: false };
      yield { toolCalls: step.toolCalls, done: true };
    },
  };
  return { provider, requests };
}

export const call = (
  name: string,
  args: Record<string, unknown>,
): ToolCall => ({ name, arguments: args });
