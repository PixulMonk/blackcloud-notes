import { describe, expect, it, vi } from "vitest";

vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn(), dismiss: vi.fn() },
}));
vi.mock("@/lib/axios", () => ({
  axiosInstance: {
    post: vi.fn(),
    patch: vi.fn(),
    interceptors: { response: { use: vi.fn() } },
  },
}));

import { axiosInstance } from "@/lib/axios";
import { treeFingerprint } from "@/lib/ai/rag/noteIndex";
import { createAppNoteHost } from "@/lib/ai/tools/appHost";
import { getDataActions } from "@/store/useDataStore";

const MODEL = "nomic-embed-text";
const key = new Uint8Array(32).fill(1);

const created = (node: object) => ({ data: { data: node } });

// Goes through the real save, unlike the tests that set updatedAt by hand.
describe("search index after an edit", () => {
  it("is rebuilt when a note's content is saved", async () => {
    // The note sits in a folder, so the fix has to search the whole tree.
    vi.mocked(axiosInstance.post)
      .mockResolvedValueOnce(created({ _id: "folder", type: "folder" }))
      .mockResolvedValueOnce(
        created({ _id: "n1", fileId: "f1", type: "file", parentId: "folder" }),
      );
    vi.mocked(axiosInstance.patch).mockResolvedValue({ data: {} });

    const actions = getDataActions();
    await actions.addNode({ type: "folder", dataEncryptionKey: key });
    await actions.addNode({
      type: "file",
      dataEncryptionKey: key,
      parentId: "folder",
    });

    const host = createAppNoteHost();
    const before = treeFingerprint(host, MODEL);

    await actions.updateNote("new cipher", "f1");

    expect(treeFingerprint(host, MODEL)).not.toBe(before);
  });
});
