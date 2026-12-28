import type { JSONContent } from "@tiptap/core";

import { encryptAESGCM } from "@/lib/crypto/aes";

// Note content is saved as the editor's JSON, encrypted with the vault key.
// Everything that changes a note, including text written by the local AI,
// goes through this one path, so the server only ever receives ciphertext.
export async function encryptNoteContent(
  content: JSONContent,
  dataEncryptionKey: Uint8Array,
): Promise<string> {
  return encryptAESGCM(JSON.stringify(content), dataEncryptionKey);
}

interface SaveDeps {
  setSyncing: (value: boolean) => void;
  updateNote: (encryptedContent: string, fileId: string) => Promise<unknown>;
}

// Saves that haven't finished yet, by note.
const pendingSaves = new Map<string, Promise<unknown>>();

// Resolves once the note's saves so far are done, whether or not they worked.
// Reading a note before then could return the text from before the save.
export const whenNoteSaved = (fileId: string): Promise<unknown> | undefined =>
  pendingSaves.get(fileId);

export function saveNoteContent(
  content: JSONContent,
  fileId: string,
  dataEncryptionKey: Uint8Array,
  deps: SaveDeps,
): Promise<void> {
  const save = encryptAndUpdate(content, fileId, dataEncryptionKey, deps);
  const pending = Promise.allSettled([pendingSaves.get(fileId), save]).then(
    () => {
      if (pendingSaves.get(fileId) === pending) pendingSaves.delete(fileId);
    },
  );
  pendingSaves.set(fileId, pending);
  return save;
}

async function encryptAndUpdate(
  content: JSONContent,
  fileId: string,
  dataEncryptionKey: Uint8Array,
  { setSyncing, updateNote }: SaveDeps,
): Promise<void> {
  setSyncing(true);
  const encryptedContent = await encryptNoteContent(content, dataEncryptionKey);
  await updateNote(encryptedContent, fileId);
}
