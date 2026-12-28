import { create } from "zustand";
import { persist } from "zustand/middleware";

import { DEFAULT_ENDPOINT } from "@/lib/ai/endpoint";
import type { AiSettings, AiSettingsActions } from "@/types/ai.types";
import { subscribeToUserId } from "./useAuthStore";

export const DEFAULT_NUM_CTX = 8192;
export const MIN_NUM_CTX = 2048;

export const DEFAULT_AI_SETTINGS: AiSettings = {
  enabled: false,
  endpoint: DEFAULT_ENDPOINT,
  model: "",
  numCtx: DEFAULT_NUM_CTX,
  askBeforeRead: false,
  useTools: false,
  disclosureAccepted: false,
};

const GUEST_KEY = "guest";

// Only these settings are stored, and only in this browser's localStorage.
// They hold no note text and no keys. Chat history is never stored (see
// useAiStore).
interface AiSettingsState {
  settingsByUser: Record<string, AiSettings>;
  currentUserId: string | null;
  setCurrentUser: (userId: string | null) => void;
  actions: AiSettingsActions;
}

const keyFor = (userId: string | null) => userId ?? GUEST_KEY;

export const useAiSettingsStore = create<AiSettingsState>()(
  persist(
    (set, get) => ({
      settingsByUser: {},
      currentUserId: null,
      setCurrentUser: (userId) => set({ currentUserId: userId }),
      actions: {
        update: (patch) => {
          const key = keyFor(get().currentUserId);
          set((state) => ({
            settingsByUser: {
              ...state.settingsByUser,
              [key]: {
                ...DEFAULT_AI_SETTINGS,
                ...state.settingsByUser[key],
                ...patch,
              },
            },
          }));
        },
      },
    }),
    {
      name: "blackcloud-ai-settings",
      partialize: (state) => ({
        settingsByUser: state.settingsByUser,
        currentUserId: state.currentUserId,
      }),
    },
  ),
);

// Settings follow the signed-in account, like the theme does.
subscribeToUserId((userId) => {
  useAiSettingsStore.getState().setCurrentUser(userId);
});

const selectSettings = (s: AiSettingsState): AiSettings => ({
  ...DEFAULT_AI_SETTINGS,
  ...s.settingsByUser[keyFor(s.currentUserId)],
});

// Returns a stable reference per (user, stored value) so components only
// re-render when settings actually change.
let lastKey: AiSettings | undefined;
let lastValue: AiSettings = DEFAULT_AI_SETTINGS;
const selectStable = (s: AiSettingsState): AiSettings => {
  const stored = s.settingsByUser[keyFor(s.currentUserId)];
  if (stored === lastKey) return lastValue;
  lastKey = stored;
  lastValue = selectSettings(s);
  return lastValue;
};

export const useAiSettings = (): AiSettings => useAiSettingsStore(selectStable);
export const useAiSettingsActions = (): AiSettingsActions =>
  useAiSettingsStore((s) => s.actions);
export const useAiEnabled = (): boolean =>
  useAiSettingsStore((s) => selectStable(s).enabled);

// For code outside React components.
export const getAiSettings = (): AiSettings =>
  selectStable(useAiSettingsStore.getState());

export const subscribeToAiEnabled = (
  callback: (enabled: boolean) => void,
): (() => void) =>
  useAiSettingsStore.subscribe((state, prev) => {
    const now = selectSettings(state).enabled;
    if (now !== selectSettings(prev).enabled) callback(now);
  });
