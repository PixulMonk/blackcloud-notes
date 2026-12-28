import { decryptAESGCM, encryptAESGCM } from "@/lib/crypto/aes";
import { saveNoteContent } from "@/lib/editor/saveNote";
import { findNodeRecursive } from "@/lib/tree/treeHelpers";
import type { NoteHost } from "@/lib/ai/tools/types";
import { getAppActions } from "@/store/useAppStore";
import { getDataActions, getDataTree } from "@/store/useDataStore";
import { getActiveEditor } from "@/store/useEditorRefStore";
import { getTreeUIState } from "@/store/useTreeUIStore";
import { getDataEncryptionKey } from "@/store/useVaultStore";

// The tools' view of the real app. Everything goes through the existing
// stores and the existing encrypt/decrypt helpers, so the server only ever
// sees ciphertext.
const dek = (): Uint8Array => {
  const key = getDataEncryptionKey();
  if (!key) throw new Error("The vault is locked.");
  return key;
};

// The editor is read-only until its note has loaded. Until then it doesn't hold
// that note's text, so it must not be read from or saved.
const loadedEditor = () => {
  const editor = getActiveEditor();
  return editor && !editor.isDestroyed && editor.isEditable ? editor : null;
};

export function createAppNoteHost(): NoteHost {
  return {
    tree: getDataTree,
    openFileId: () => getTreeUIState().selectedFileId,
    editor: loadedEditor,

    async fetchCipher(fileId) {
      const note = await getDataActions().fetchNoteQuiet(fileId);
      // A failed request is an error, not an empty note.
      if (!note) throw new Error("The note couldn't be loaded.");
      return note.encryptedContent || null;
    },

    async fetchAllCiphers() {
      const notes = await getDataActions().fetchAllNotes();
      if (!notes) return null;
      return notes
        .filter((n) => !!n.encryptedContent)
        .map((n) => ({ fileId: n._id, cipher: n.encryptedContent! }));
    },

    decrypt: (cipher) => decryptAESGCM(cipher, dek()),
    encrypt: (plain) => encryptAESGCM(plain, dek()),

    async createFile(title, parentId) {
      const created = await getDataActions().addNode({
        type: "file",
        dataEncryptionKey: dek(),
        title,
        parentId,
      });
      return created?.fileId
        ? { nodeId: created._id, fileId: created.fileId }
        : null;
    },

    async saveNote(fileId, cipher) {
      return (await getDataActions().updateNote(cipher, fileId)) !== null;
    },

    openNode(nodeId) {
      const node = findNodeRecursive(getDataTree(), nodeId);
      if (!node) return;
      // The same two steps as clicking the note in the sidebar.
      getTreeUIState().actions.selectNode(node);
      getAppActions().setActiveView({ type: "editor" });
    },

    async flushOpenNote() {
      const editor = loadedEditor();
      const fileId = getTreeUIState().selectedFileId;
      if (!editor || !fileId) return;
      const { setSyncing, updateNote } = getDataActions();
      await saveNoteContent(editor.getJSON(), fileId, dek(), {
        setSyncing,
        updateNote,
      });
    },
  };
}
