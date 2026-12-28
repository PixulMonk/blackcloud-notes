import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, renderHook, waitFor } from "@testing-library/react";
import { Editor } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";

const dataEncryptionKey = new Uint8Array(32).fill(1);

vi.mock("sonner", () => ({
  toast: { error: vi.fn(), dismiss: vi.fn() },
}));
vi.mock("@/lib/axios", () => ({
  axiosInstance: { get: vi.fn(), patch: vi.fn() },
}));
vi.mock("@/store/useVaultStore", () => ({
  useDataEncryptionKey: () => dataEncryptionKey,
  getDataEncryptionKey: () => dataEncryptionKey,
}));

import { axiosInstance } from "@/lib/axios";
import useEditorContent from "@/hooks/useEditorContent";
import useEditorSync from "@/hooks/useEditorSync";

const get = vi.mocked(axiosInstance.get);
const patch = vi.mocked(axiosInstance.patch);

// Wired together the same way Editor.tsx does it.
const openNote = (editor: Editor) =>
  renderHook(() => {
    const content = useEditorContent(editor, "a");
    useEditorSync(editor, content.isContentReady ? "a" : null);
    return content;
  });

const pastAutosaveDelay = () => new Promise((r) => setTimeout(r, 1300));

describe("opening a note", () => {
  let editor: Editor;

  beforeEach(() => {
    vi.clearAllMocks();
    patch.mockResolvedValue({ data: {} });
    editor = new Editor({ extensions: [StarterKit] });
  });

  afterEach(() => {
    cleanup();
    editor.destroy();
  });

  it("stays read-only and saves nothing when the load fails", async () => {
    get.mockRejectedValue(new Error("offline"));
    const { result } = openNote(editor);
    await waitFor(() => expect(get).toHaveBeenCalled());

    editor.commands.insertContent("typed over a note that never loaded");
    await pastAutosaveDelay();

    expect(result.current.isContentReady).toBe(false);
    expect(editor.isEditable).toBe(false);
    expect(patch).not.toHaveBeenCalled();
  });

  it("saves edits once the note has loaded", async () => {
    get.mockResolvedValue({ data: { note: { encryptedContent: "" } } });
    openNote(editor);
    await waitFor(() => expect(editor.isEditable).toBe(true));

    editor.commands.insertContent("hello");
    await pastAutosaveDelay();

    expect(patch).toHaveBeenCalledTimes(1);
  });
});
