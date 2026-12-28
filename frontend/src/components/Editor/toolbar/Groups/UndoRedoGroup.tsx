import type { Editor } from "@tiptap/core";
import { useEditorState } from "@tiptap/react";
import { Undo2, Redo2 } from "lucide-react";

import { ToolbarButton } from "../ToolBarPrimitives";
import { run } from "../toolbarUtils";

interface UndoRedoGroupProps {
  editor: Editor;
}

function UndoRedoGroup({ editor }: UndoRedoGroupProps) {
  const { canUndo, canRedo } = useEditorState({
    editor,
    selector: ({ editor }) => ({
      canUndo: editor.can().undo(),
      canRedo: editor.can().redo(),
    }),
  });

  return (
    <>
      <ToolbarButton
        onClick={run(() => editor.chain().focus().undo().run())}
        disabled={!canUndo}
      >
        <Undo2 size={15} />
      </ToolbarButton>
      <ToolbarButton
        onClick={run(() => editor.chain().focus().redo().run())}
        disabled={!canRedo}
      >
        <Redo2 size={15} />
      </ToolbarButton>
    </>
  );
}

export default UndoRedoGroup;
