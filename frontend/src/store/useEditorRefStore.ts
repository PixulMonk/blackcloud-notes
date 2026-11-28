import { create } from "zustand";
import type { Editor } from "@tiptap/core";

// The editor lives inside the note view, but a few things outside it (the AI
// chat) need to read the open note. This holds a reference to it while one is
// mounted. It never holds note text itself.
interface EditorRefState {
  editor: Editor | null;
  setEditor: (editor: Editor | null) => void;
}

export const useEditorRefStore = create<EditorRefState>((set) => ({
  editor: null,
  setEditor: (editor) => set({ editor }),
}));

export const getActiveEditor = (): Editor | null =>
  useEditorRefStore.getState().editor;
