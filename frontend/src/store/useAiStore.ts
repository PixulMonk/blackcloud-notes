// The AI chat. Everything here lives in memory only: it is never written to
// localStorage, never sent to BlackCloud, and is wiped the moment the vault
// locks, the user logs out or changes, or AI is turned off.
import { create } from "zustand";

import type { ChatTurn } from "@/lib/ai/chat";
import type { ApprovalDraft, ApprovalRequest } from "@/lib/ai/tools/types";
import { subscribeToUserId } from "@/store/useAuthStore";
import { subscribeToAiEnabled } from "@/store/useAiSettingsStore";
import { subscribeToVaultLock } from "@/store/useVaultStore";

interface AiActions {
  addTurn: (turn: ChatTurn) => void;
  updateTurn: (id: string, patch: Partial<ChatTurn>) => void;
  removeTurn: (id: string) => void;
  setBusy: (busy: boolean) => void;
  setIncludeNote: (include: boolean) => void;
  setUseTools: (use: boolean) => void;
  // Shows an approval card and waits for the user. Resolves false if they
  // deny, or if the request is cancelled or the chat is wiped first.
  requestApproval: (
    draft: ApprovalDraft,
    signal: AbortSignal,
  ) => Promise<boolean>;
  resolveApproval: (id: string, approved: boolean) => void;
  setNotice: (notice: string | null) => void;
  // Registers an in-flight request so wipe() can cancel it. Returns a function
  // that removes it again.
  track: (controller: AbortController) => () => void;
  abortAll: () => void;
  clear: () => void;
}

interface AiState {
  messages: ChatTurn[];
  busy: boolean;
  includeNote: boolean;
  useTools: boolean;
  pendingApproval: ApprovalRequest | null;
  notice: string | null;
  actions: AiActions;
}

// Not part of reactive state: nothing renders from these.
const inFlight = new Set<AbortController>();
const approvalWaiters = new Map<string, (approved: boolean) => void>();

// Denies anything still waiting for an answer.
const denyAllApprovals = () => {
  for (const settle of approvalWaiters.values()) settle(false);
  approvalWaiters.clear();
};

const emptyState = {
  messages: [] as ChatTurn[],
  busy: false,
  useTools: false,
  pendingApproval: null as ApprovalRequest | null,
  notice: null as string | null,
};

export const useAiStore = create<AiState>((set) => ({
  ...emptyState,
  includeNote: false,
  actions: {
    addTurn: (turn) => set((s) => ({ messages: [...s.messages, turn] })),
    // A turn that has been cleared away is simply not updated, so a request
    // that finishes after a wipe can't bring text back.
    updateTurn: (id, patch) =>
      set((s) =>
        s.messages.some((m) => m.id === id)
          ? {
              messages: s.messages.map((m) =>
                m.id === id ? { ...m, ...patch } : m,
              ),
            }
          : s,
      ),
    removeTurn: (id) =>
      set((s) => ({ messages: s.messages.filter((m) => m.id !== id) })),
    setBusy: (busy) => set({ busy }),
    setUseTools: (useTools) => set({ useTools }),
    requestApproval: (draft, signal) =>
      new Promise<boolean>((resolve) => {
        if (signal.aborted) return resolve(false);
        const id = crypto.randomUUID();

        const settle = (approved: boolean) => {
          signal.removeEventListener("abort", onAbort);
          approvalWaiters.delete(id);
          set((s) =>
            s.pendingApproval?.id === id ? { pendingApproval: null } : s,
          );
          resolve(approved);
        };
        const onAbort = () => settle(false);

        signal.addEventListener("abort", onAbort);
        approvalWaiters.set(id, settle);
        set({ pendingApproval: { ...draft, id } });
      }),
    resolveApproval: (id, approved) => approvalWaiters.get(id)?.(approved),
    setIncludeNote: (includeNote) => set({ includeNote }),
    setNotice: (notice) => set({ notice }),
    track: (controller) => {
      inFlight.add(controller);
      return () => inFlight.delete(controller);
    },
    abortAll: () => {
      for (const controller of inFlight) controller.abort();
      inFlight.clear();
    },
    clear: () => {
      for (const controller of inFlight) controller.abort();
      inFlight.clear();
      denyAllApprovals();
      set({ ...emptyState });
    },
  },
}));

export const getAiActions = (): AiActions => useAiStore.getState().actions;

export const useChatMessages = () => useAiStore((s) => s.messages);
export const useChatBusy = () => useAiStore((s) => s.busy);
export const useChatNotice = () => useAiStore((s) => s.notice);
export const useIncludeNote = () => useAiStore((s) => s.includeNote);
export const useUseTools = () => useAiStore((s) => s.useTools);
export const usePendingApproval = () => useAiStore((s) => s.pendingApproval);
export const useAiActions = (): AiActions => useAiStore((s) => s.actions);

const wipe = () => getAiActions().clear();

subscribeToVaultLock(wipe);
subscribeToUserId(wipe);
subscribeToAiEnabled((enabled) => {
  if (!enabled) wipe();
});
