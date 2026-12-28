import type { Note } from "../src/lib/ai/eval/types";
import type { NoteHost } from "../src/lib/ai/tools/types";
import type { TreeNode } from "../src/types/treeStore.types";

// Minimal TipTap doc: one paragraph per non-empty line. searchNotes flattens
// notes to plain text, so structure (headings, lists) doesn't matter here.
function markdownToDoc(markdown: string) {
  return {
    type: "doc",
    content: markdown
      .split("\n")
      .filter((line) => line.trim() !== "")
      .map((line) => ({
        type: "paragraph",
        content: [{ type: "text", text: line }],
      })),
  };
}

const notUsed = () => {
  throw new Error("not used by retrieval");
};

// A read-only NoteHost over the fixture notes. No encryption, editor or
// network: it only has to make the real search code run on known data.
export function makeFixtureHost(notes: Note[]): NoteHost {
  // Node id and file id are both the fixture id, so ids returned by search
  // are already fixture ids.
  const tree: TreeNode[] = notes.map((n) => ({
    _id: n.id,
    userId: "fixture",
    type: "file" as const,
    position: 0,
    title: n.title,
    fileId: n.id,
    parentId: null,
  }));
  const ciphers = notes.map((n) => ({
    fileId: n.id,
    cipher: JSON.stringify(markdownToDoc(n.markdown)),
  }));

  return {
    tree: () => tree,
    openFileId: () => null,
    editor: () => null,
    fetchAllCiphers: async () => ciphers,
    decrypt: async (cipher) => cipher,

    fetchCipher: notUsed,
    encrypt: notUsed,
    createFile: notUsed,
    saveNote: notUsed,
    openNode: notUsed,
    flushOpenNote: notUsed,
  };
}
