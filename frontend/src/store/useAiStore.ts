// The AI chat. Everything here lives in memory only: it is never written to
// localStorage, never sent to BlackCloud, and is wiped the moment the vault
// locks, the user logs out or changes, or AI is turned off.
import { create } from "zustand";

import type { ChatTurn } from "@/lib/ai/chat";
import { subscribeToUserId } from "@/store/useAuthStore";
import { subscribeToAiEnabled } from "@/store/useAiSettingsStore";
import { subscribeToVaultLock } from "@/store/useVaultStore";

interface AiActions {
  addTurn: (turn: ChatTurn) => void;
  updateTurn: (id: string, patch: Partial<ChatTurn>) => void;
  setBusy: (busy: boolean) => void;
  setIncludeNote: (include: boolean) => void;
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
  notice: string | null;
  actions: AiActions;
}

// Not part of reactive state: nothing renders from these.
const inFlight = new Set<AbortController>();

const emptyState = {
  messages: [] as ChatTurn[],
  busy: false,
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
    setBusy: (busy) => set({ busy }),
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
      set({ ...emptyState });
    },
  },
}));

export const getAiActions = (): AiActions => useAiStore.getState().actions;

export const useChatMessages = () => useAiStore((s) => s.messages);
export const useChatBusy = () => useAiStore((s) => s.busy);
export const useChatNotice = () => useAiStore((s) => s.notice);
export const useIncludeNote = () => useAiStore((s) => s.includeNote);
export const useAiActions = (): AiActions => useAiStore((s) => s.actions);

const wipe = () => getAiActions().clear();

subscribeToVaultLock(wipe);
subscribeToUserId(wipe);
subscribeToAiEnabled((enabled) => {
  if (!enabled) wipe();
});
