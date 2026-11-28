export type AppView =
  | { type: "empty" }
  | { type: "editor" }
  | { type: "trash" }
  | { type: "archived" }
  | { type: "support" };
// Add new types along with renderView function at HomePage.tsx

export type SettingsTab =
  | "account"
  | "security"
  | "vault"
  | "appearance"
  | "advanced";

export interface AppState {
  activeView: AppView;
  isSettingsOpen: boolean;
  settingsTab: SettingsTab;
  isChatOpen: boolean;
  actions: AppStateActions;
}

export interface AppStateActions {
  setActiveView: (view: AppView) => void;
  openSettings: (tab: SettingsTab) => void;
  closeSettings: () => void;
  setSettingsTab: (tab: SettingsTab) => void;
  toggleChat: () => void;
  closeChat: () => void;
}
