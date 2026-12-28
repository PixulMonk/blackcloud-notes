import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, renderHook, waitFor } from "@testing-library/react";
import { Editor } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";

const vault = vi.hoisted(() => ({ key: undefined as Uint8Array | undefined }));

vi.mock("sonner", () => ({
  toast: { error: vi.fn(), dismiss: vi.fn() },
}));
vi.mock("@/lib/axios", () => ({
  axiosInstance: { get: vi.fn(), patch: vi.fn() },
}));
vi.mock("@/store/useVaultStore", () => ({
  useDataEncryptionKey: () => vault.key,
  getDataEncryptionKey: () => vault.key,
}));

import { axiosInstance } from "@/lib/axios";
import useEditorContent from "@/hooks/useEditorContent";
import useEditorSync from "@/hooks/useEditorSync";
import { decryptAESGCM, encryptAESGCM } from "@/lib/crypto/aes";

const get = vi.mocked(axiosInstance.get);
const patch = vi.mocked(axiosInstance.patch);

const doc = (text: string) => ({
  type: "doc",
  content: [{ type: "paragraph", content: [{ type: "text", text }] }],
});

let editor: Editor;

const serveNote = async (text: string) => {
  const encryptedContent = await encryptAESGCM(
    JSON.stringify(doc(text)),
    vault.key!,
  );
  get.mockResolvedValue({ data: { note: { encryptedContent } } });
};

// Wired together the same way Editor.tsx does it.
const openNote = async (fileId: string) => {
  const hook = renderHook(() => {
    const content = useEditorContent(editor, fileId);
    useEditorSync(editor, content.isContentReady ? fileId : null);
  });
  await waitFor(() => expect(editor.isEditable).toBe(true));
  return hook;
};

describe("switching notes", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vault.key = new Uint8Array(32).fill(1);
    patch.mockResolvedValue({ data: {} });
    editor = new Editor({ extensions: [StarterKit] });
  });

  afterEach(() => {
    cleanup();
    editor.destroy();
  });

  it("does not let undo remove a note's loaded content", async () => {
    await serveNote("saved text");
    await openNote("a");

    expect(editor.can().undo()).toBe(false);
    editor.commands.undo();
    expect(editor.getText()).toBe("saved text");
  });

  it("saves a pending edit to the note that was edited", async () => {
    await serveNote("saved text");
    const hook = await openNote("a");

    editor.commands.insertContent("new ");
    hook.unmount();

    await waitFor(() => expect(patch).toHaveBeenCalledTimes(1));
    const [url, body] = patch.mock.calls[0] as [
      string,
      { encryptedContent: string },
    ];
    expect(url).toBe("notes/a");
    expect(
      await decryptAESGCM(body.encryptedContent, vault.key!),
    ).toContain("new ");
  });

  it("saves nothing on leaving a note that wasn't edited", async () => {
    await serveNote("saved text");
    const hook = await openNote("a");

    hook.unmount();
    await new Promise((r) => setTimeout(r, 50));

    expect(patch).not.toHaveBeenCalled();
  });

  it("does not save a pending edit once the vault has locked", async () => {
    await serveNote("saved text");
    const hook = await openNote("a");

    editor.commands.insertContent("new ");
    vault.key!.fill(0);
    vault.key = undefined;
    hook.unmount();
    await new Promise((r) => setTimeout(r, 50));

    expect(patch).not.toHaveBeenCalled();
  });

  it("waits for a note's save before loading it again", async () => {
    await serveNote("saved text");
    const hook = await openNote("a");
    let finishSave!: () => void;
    patch.mockReturnValue(
      new Promise((resolve) => (finishSave = () => resolve({ data: {} }))),
    );

    editor.commands.insertContent("new ");
    hook.unmount();
    await waitFor(() => expect(patch).toHaveBeenCalled());
    get.mockClear();
    renderHook(() => useEditorContent(editor, "a"));
    await new Promise((r) => setTimeout(r, 50));
    expect(get).not.toHaveBeenCalled();

    finishSave();
    await waitFor(() => expect(get).toHaveBeenCalled());
  });
});
