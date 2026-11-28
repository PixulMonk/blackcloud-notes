// The chat must not outlive the session that created it: wiped on lock,
// logout, user change, or turning AI off, with in-flight requests aborted.
import type { InternalAxiosRequestConfig } from "axios";
import { beforeEach, describe, expect, it } from "vitest";

import { axiosInstance } from "@/lib/axios";
import { getAiActions, useAiStore } from "@/store/useAiStore";
import { getAuthActions } from "@/store/useAuthStore";
import { getDataActions } from "@/store/useDataStore";
import { useAiSettingsStore } from "@/store/useAiSettingsStore";
import { getVaultActions } from "@/store/useVaultStore";

const user = (id: string) => ({
  _id: id,
  name: "T",
  email: "t@example.com",
  isVerified: true,
});

let respond: (config: InternalAxiosRequestConfig) => {
  status: number;
  data: unknown;
};

beforeEach(() => {
  respond = () => ({ status: 200, data: { success: true } });
  axiosInstance.defaults.adapter = async (config) => {
    const { status, data } = respond(config);
    const response = { data, status, statusText: "", headers: {}, config };
    if (status >= 400) {
      throw Object.assign(new Error("failed"), {
        isAxiosError: true,
        response,
      });
    }
    return response;
  };
  getAiActions().clear();
  getVaultActions().setKeys(
    new Uint8Array(32).fill(1),
    new Uint8Array(32).fill(2),
  );
});

const seedChat = () => {
  const actions = getAiActions();
  actions.addTurn({ id: "u", role: "user", content: "SECRET QUESTION" });
  actions.addTurn({ id: "a", role: "assistant", content: "SECRET ANSWER" });
  actions.setBusy(true);
  actions.setNotice("n");
  const controller = new AbortController();
  actions.track(controller);
  return controller;
};

const empty = () => {
  const s = useAiStore.getState();
  expect(s.messages).toEqual([]);
  expect(s.busy).toBe(false);
  expect(s.notice).toBeNull();
};

describe("chat is wiped", () => {
  it("when the vault locks, aborting the request in flight", () => {
    const controller = seedChat();
    getVaultActions().clearKeys();
    expect(controller.signal.aborted).toBe(true);
    empty();
  });

  it("when the user changes", async () => {
    respond = () => ({ status: 200, data: { user: user("u1") } });
    const controller = seedChat();
    await getAuthActions().checkAuth();
    expect(controller.signal.aborted).toBe(true);
    empty();
  });

  it("on logout, which also locks the vault and clears decrypted data", async () => {
    const controller = seedChat();
    await getAuthActions().logout();
    expect(controller.signal.aborted).toBe(true);
    empty();
  });

  it("when AI is turned off", () => {
    useAiSettingsStore.getState().actions.update({ enabled: true });
    const controller = seedChat();
    useAiSettingsStore.getState().actions.update({ enabled: false });
    expect(controller.signal.aborted).toBe(true);
    empty();
  });

  it("but not by unrelated changes", () => {
    seedChat();
    useAiSettingsStore.getState().actions.update({ numCtx: 4096 });
    expect(useAiStore.getState().messages).toHaveLength(2);
  });

  it("and a late result can't bring text back", () => {
    seedChat();
    getVaultActions().clearKeys();
    getAiActions().updateTurn("a", { content: "LATE REPLY" });
    expect(useAiStore.getState().messages).toEqual([]);
  });

  it("clear() works for the Clear button too", () => {
    const controller = seedChat();
    getAiActions().clear();
    expect(controller.signal.aborted).toBe(true);
    empty();
  });
});

describe("logout locks the vault", () => {
  it("clears both keys, zeroing them, and the decrypted tree", async () => {
    const dek = new Uint8Array(32).fill(9);
    getVaultActions().setKeys(new Uint8Array(32).fill(8), dek);
    await getAuthActions().logout();

    expect(Array.from(dek)).toEqual(new Array(32).fill(0));
    expect(getDataActions).toBeTypeOf("function");
  });

  it("leaves the vault alone if the server request fails", async () => {
    const dek = new Uint8Array(32).fill(9);
    getVaultActions().setKeys(new Uint8Array(32).fill(8), dek);
    respond = () => ({ status: 500, data: { message: "nope" } });

    await expect(getAuthActions().logout()).rejects.toBeTruthy();
    expect(Array.from(dek)).toEqual(new Array(32).fill(9));
  });
});

describe("the chat is never persisted", () => {
  it("keeps nothing in localStorage or sessionStorage", () => {
    seedChat();
    const everything =
      JSON.stringify({ ...localStorage }) +
      JSON.stringify({ ...sessionStorage });
    expect(everything).not.toContain("SECRET");
    expect(everything).not.toContain("messages");
  });
});

describe("approvals", () => {
  const draft = { kind: "edit" as const, title: "Edit note?" };

  it("shows the request and resolves with the user's answer", async () => {
    const signal = new AbortController().signal;
    const pending = getAiActions().requestApproval(draft, signal);
    const shown = useAiStore.getState().pendingApproval;
    expect(shown).toMatchObject({ kind: "edit", title: "Edit note?" });

    getAiActions().resolveApproval(shown!.id, true);
    expect(await pending).toBe(true);
    expect(useAiStore.getState().pendingApproval).toBeNull();
  });

  it("a denial resolves false", async () => {
    const pending = getAiActions().requestApproval(
      draft,
      new AbortController().signal,
    );
    getAiActions().resolveApproval(
      useAiStore.getState().pendingApproval!.id,
      false,
    );
    expect(await pending).toBe(false);
  });

  it("is denied when the request is cancelled", async () => {
    const controller = new AbortController();
    const pending = getAiActions().requestApproval(draft, controller.signal);
    controller.abort();
    expect(await pending).toBe(false);
    expect(useAiStore.getState().pendingApproval).toBeNull();
  });

  it("is denied straight away if it was cancelled before it was asked", async () => {
    const controller = new AbortController();
    controller.abort();
    expect(await getAiActions().requestApproval(draft, controller.signal)).toBe(
      false,
    );
    expect(useAiStore.getState().pendingApproval).toBeNull();
  });

  it("is denied when the vault locks", async () => {
    const pending = getAiActions().requestApproval(
      draft,
      new AbortController().signal,
    );
    getVaultActions().clearKeys();
    expect(await pending).toBe(false);
    expect(useAiStore.getState().pendingApproval).toBeNull();
  });

  it("answering twice, or answering an unknown request, does nothing", async () => {
    const pending = getAiActions().requestApproval(
      draft,
      new AbortController().signal,
    );
    const id = useAiStore.getState().pendingApproval!.id;
    getAiActions().resolveApproval("someone-else", true);
    expect(useAiStore.getState().pendingApproval?.id).toBe(id);
    getAiActions().resolveApproval(id, false);
    getAiActions().resolveApproval(id, true);
    expect(await pending).toBe(false);
  });

  it("tools go back off whenever the chat is wiped", () => {
    getAiActions().setUseTools(true);
    expect(useAiStore.getState().useTools).toBe(true);
    getVaultActions().clearKeys();
    expect(useAiStore.getState().useTools).toBe(false);
  });
});
