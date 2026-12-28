import { useState, useEffect } from "react";
import { type Editor } from "@tiptap/react";
import { toast } from "sonner";

import { useData, useDataActions } from "@/store/useDataStore";
import { useDataEncryptionKey } from "@/store/useVaultStore";
import { decryptAESGCM } from "@/lib/crypto/aes";
import { whenNoteSaved } from "@/lib/editor/saveNote";

const useEditorContent = (
  editor: Editor | null,
  selectedFileId: string | null,
) => {
  const [showSkeleton, setShowSkeleton] = useState(false);
  const [loadedFileId, setLoadedFileId] = useState<string | null>(null);
  // Only true once this note's content is in the editor. Editing and autosave
  // wait for it, so a failed load can't overwrite the note with an empty one.
  const isContentReady = !!selectedFileId && loadedFileId === selectedFileId;

  const { isFetchingContent } = useData();

  const { fetchNodeContent } = useDataActions();
  const dataEncryptionKey = useDataEncryptionKey();

  useEffect(() => {
    if (!isFetchingContent) {
      setShowSkeleton(false);
      return;
    }
    const timeout = setTimeout(() => setShowSkeleton(true), 200);
    return () => clearTimeout(timeout);
  }, [isFetchingContent]);

  useEffect(() => {
    if (!editor || editor.isDestroyed) return;
    editor.setEditable(isContentReady, false);
  }, [editor, isContentReady]);

  useEffect(() => {
    if (!selectedFileId || !editor || editor.isDestroyed) return;

    let cancelled = false;
    setLoadedFileId(null);
    // Loading isn't an edit. If it were in the history, undo could blank the
    // note, and autosave would save that.
    editor.chain().setMeta("addToHistory", false).clearContent().run();

    const loadContent = async () => {
      try {
        await whenNoteSaved(selectedFileId);
        if (cancelled) return;

        const content = await fetchNodeContent(selectedFileId);
        // A failed request returns null, and the store has already said so.
        if (cancelled || editor.isDestroyed || !content) return;

        if (!content.encryptedContent) {
          setLoadedFileId(selectedFileId);
          return;
        }

        // Wait for the key; the effect will retry when it becomes available.
        if (!dataEncryptionKey) return;

        const decrypted = await decryptAESGCM(
          content.encryptedContent,
          dataEncryptionKey,
        );
        if (cancelled || editor.isDestroyed) return;

        editor
          .chain()
          .setMeta("addToHistory", false)
          .setContent(JSON.parse(decrypted))
          .run();
        setLoadedFileId(selectedFileId);
      } catch (error) {
        if (!cancelled) {
          console.error("Failed to load note content:", error);
          toast.error("Couldn't load the note.");
        }
      }
    };

    void loadContent();
    return () => {
      cancelled = true;
    };
  }, [selectedFileId, editor, fetchNodeContent, dataEncryptionKey]);

  return { showSkeleton, isFetchingContent, isContentReady };
};

export default useEditorContent;
