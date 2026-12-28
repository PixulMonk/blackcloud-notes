import { beforeEach, describe, expect, it, vi } from "vitest";
import { AxiosError, type AxiosResponse } from "axios";

vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn(), dismiss: vi.fn() },
}));
vi.mock("@/lib/axios", () => ({
  axiosInstance: { patch: vi.fn(), delete: vi.fn() },
}));

import { toast } from "sonner";
import { axiosInstance } from "@/lib/axios";
import { getDataActions } from "@/store/useDataStore";

const patch = vi.mocked(axiosInstance.patch);

const failure = (status: number) =>
  new AxiosError("failed", undefined, undefined, undefined, {
    status,
    data: {},
  } as AxiosResponse);

describe("data store toasts", () => {
  beforeEach(() => vi.clearAllMocks());

  it("keeps one toast per note when saving fails", async () => {
    patch.mockRejectedValue(failure(500));

    await getDataActions().updateNote("cipher", "a");

    expect(toast.error).toHaveBeenCalledWith("Couldn't save your note.", {
      id: "save-failed-a",
      duration: Infinity,
    });
  });

  it("clears the toast once that note saves", async () => {
    patch.mockResolvedValue({ data: {} });

    await getDataActions().updateNote("cipher", "a");

    expect(toast.dismiss).toHaveBeenCalledWith("save-failed-a");
  });

  it("says which action failed", async () => {
    patch.mockRejectedValue(failure(500));

    await getDataActions().archiveNode("a");

    expect(toast.error).toHaveBeenCalledWith(
      "Couldn't archive the item.",
      undefined,
    );
  });

  it("confirms an action that removes something from view", async () => {
    vi.mocked(axiosInstance.delete).mockResolvedValue({ data: {} });

    await getDataActions().emptyTrash();

    expect(toast.success).toHaveBeenCalledWith("Trash emptied.");
  });

  it("stays quiet on a 401, which signs the user out", async () => {
    patch.mockRejectedValue(failure(401));

    await getDataActions().archiveNode("a");

    expect(toast.error).not.toHaveBeenCalled();
  });
});
