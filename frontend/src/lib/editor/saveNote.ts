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

export async function saveNoteContent(
  content: JSONContent,
  fileId: string,
  dataEncryptionKey: Uint8Array,
  { setSyncing, updateNote }: SaveDeps,
): Promise<void> {
  setSyncing(true);
  const encryptedContent = await encryptNoteContent(content, dataEncryptionKey);
  await updateNote(encryptedContent, fileId);
}
