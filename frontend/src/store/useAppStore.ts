// store/useAppStore.ts
import { create } from "zustand";
import type { AppState, AppStateActions, SettingsTab } from "@/types/app.types";

const useAppStore = create<AppState>((set) => ({
  activeView: { type: "empty" },
  isSettingsOpen: false,
  settingsTab: "account",
  isChatOpen: false,
  actions: {
    setActiveView: (view) => set({ activeView: view }),
    openSettings: (tab: SettingsTab = "account") =>
      set({ isSettingsOpen: true, settingsTab: tab }),
    closeSettings: () => set({ isSettingsOpen: false }),
    setSettingsTab: (tab: SettingsTab) => set({ settingsTab: tab }),
    toggleChat: () => set((s) => ({ isChatOpen: !s.isChatOpen })),
    closeChat: () => set({ isChatOpen: false }),
  },
}));

export const useActiveView = () => useAppStore((s) => s.activeView);
export const useIsSettingsOpen = () => useAppStore((s) => s.isSettingsOpen);
export const useIsChatOpen = () => useAppStore((s) => s.isChatOpen);
export const useSettingsTab = () => useAppStore((s) => s.settingsTab);
export const useAppStoreActions = (): AppStateActions =>
  useAppStore((s) => s.actions);

export const getAppActions = (): AppStateActions =>
  useAppStore.getState().actions;
