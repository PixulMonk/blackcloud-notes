import { useEffect, useMemo, useState } from "react";
import { EditorContent, EditorContext } from "@tiptap/react";
import { PenLine } from "lucide-react";

import useEditorSetup from "@/hooks/useEditorSetup";
import useEditorContent from "@/hooks/useEditorContent";
import useEditorSync from "@/hooks/useEditorSync";
import { useTreeUI } from "@/store/useTreeUIStore";
import { useEditorRefStore } from "@/store/useEditorRefStore";

import MenuBar from "./MenuBar";
import { SkeletonText } from "./SkeletonText";
import TableBubbleMenu from "./TableBubbleMenu";
import SyncingIndicator from "./SyncingIndicator";
import TabBar from "./TabBar";

const formatDate = (iso?: string) => {
  if (!iso) return null;
  return new Date(iso).toLocaleDateString("en-US", {
    month: "long",
    day: "numeric",
    year: "numeric",
  });
};

const NoteEditor = () => {
  const { selectedFileId, selectedNode } = useTreeUI();
  const editor = useEditorSetup();
  const [isFocused, setIsFocused] = useState(false);
  const { showSkeleton, isFetchingContent, isContentReady } = useEditorContent(
    editor,
    selectedFileId,
  );

  useEditorSync(editor, isContentReady ? selectedFileId : null);

  // Lets the AI chat see the open note.
  const setActiveEditor = useEditorRefStore((s) => s.setEditor);
  useEffect(() => {
    setActiveEditor(editor);
    return () => setActiveEditor(null);
  }, [editor, setActiveEditor]);

  const isEmpty = !isFetchingContent && (editor?.isEmpty ?? true);

  const providerValue = useMemo(() => ({ editor }), [editor]);

  return (
    <EditorContext.Provider value={providerValue}>
      <div className="flex flex-col h-full">
        {/* Sticky tabs and toolbar */}
        {selectedFileId && (
          <div className="sticky top-0 z-10 bg-background border-b border-border/50">
            <TabBar />
            {!isFetchingContent && (
              <div className="flex justify-center">
                <MenuBar editor={editor} />
              </div>
            )}
          </div>
        )}

        {/* Scrollable content area */}
        <div className="flex-1 overflow-y-auto">
          <div className="max-w-3xl mx-auto px-8 pt-8 pb-10">
            <div className="pt-2 text-sm">
              <SyncingIndicator />
            </div>
            {/* Metadata row */}
            {selectedNode?.createdAt && (
              <div className="flex items-center gap-4 mb-6 text-xs text-muted-foreground">
                <span>
                  Created{" "}
                  <span className="text-foreground/70">
                    {formatDate(selectedNode.createdAt)}
                  </span>
                </span>
              </div>
            )}

            {/* Content */}
            {showSkeleton ? (
              <SkeletonText />
            ) : (
              <div
                className="relative group cursor-text pb-[40vh]"
                onClick={(e) => {
                  // clicking the empty space below the text puts the caret at the end
                  if (e.target === e.currentTarget) {
                    editor?.commands.focus("end");
                  } else {
                    editor?.commands.focus();
                  }
                }}
              >
                {isContentReady && isEmpty && !isFocused && (
                  <div className="absolute top-0 left-0 flex items-center gap-2 text-muted-foreground/40 pointer-events-none transition-colors group-hover:text-muted-foreground/60">
                    <PenLine size={13} />
                    <span className="text-sm">Start writing…</span>
                  </div>
                )}
                <TableBubbleMenu editor={editor} />
                <EditorContent
                  editor={editor}
                  onFocus={() => setIsFocused(true)}
                  onBlur={() => setIsFocused(false)}
                  className="prose dark:prose-invert max-w-full"
                />
              </div>
            )}
          </div>
        </div>
      </div>
    </EditorContext.Provider>
  );
};

// Each note gets its own editor, so undo history never crosses notes.
const Editor = () => {
  const { selectedFileId } = useTreeUI();
  return <NoteEditor key={selectedFileId} />;
};

export default Editor;
