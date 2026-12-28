import { useEffect } from 'react';

import { useData, useDataActions } from '@/store/useDataStore';
import {
  getDataEncryptionKey,
  useDataEncryptionKey,
} from '@/store/useVaultStore';
import { type Editor } from '@tiptap/react';
import { saveNoteContent } from '@/lib/editor/saveNote';

const useEditorSync = (
  editor: Editor | null,
  selectedFileId: string | null,
) => {
  const { isSyncing } = useData();
  const { setSyncing, updateNote } = useDataActions();

  const dataEncryptionKey = useDataEncryptionKey();

  useEffect(() => {
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      if (isSyncing) {
        e.preventDefault();
      }
    };

    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [isSyncing]);

  useEffect(() => {
    if (!editor || !selectedFileId || !dataEncryptionKey) return;

    // Set while an edit is still waiting to be saved.
    let timeout: ReturnType<typeof setTimeout> | undefined;

    const save = () => {
      timeout = undefined;
      return saveNoteContent(
        editor.getJSON(),
        selectedFileId,
        dataEncryptionKey,
        { setSyncing, updateNote },
      );
    };

    const handleUpdate = () => {
      clearTimeout(timeout);
      timeout = setTimeout(save, 1000);
    };

    editor.on('update', handleUpdate);

    return () => {
      editor.off('update', handleUpdate);
      if (timeout === undefined) return;
      clearTimeout(timeout);
      // Leaving the note: save now. Not if the vault has locked, because
      // locking zeroes the key in place and the note would be encrypted with it.
      if (getDataEncryptionKey() === dataEncryptionKey) void save();
    };
  }, [editor, selectedFileId, dataEncryptionKey]);
};

export default useEditorSync;
