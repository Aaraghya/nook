import { create } from "zustand";
import type { TabId } from "../types";

interface UiState {
  /** Currently open section in the panel. */
  activeTab: TabId;
  setActiveTab: (tab: TabId) => void;
  /** False while the window is hidden or animating shut. */
  windowOpen: boolean;
  setWindowOpen: (open: boolean) => void;
  settingsOpen: boolean;
  setSettingsOpen: (open: boolean) => void;
}

/**
 * UI-only state (which tab is open, etc.). Module data lives in its own
 * store per feature (music and clipboard) once those
 * milestones land, keeping this store trivial and predictable.
 */
export const useUiStore = create<UiState>((set) => ({
  activeTab: "clipboard",
  setActiveTab: (tab) => set({ activeTab: tab }),
  windowOpen: false,
  setWindowOpen: (windowOpen) => set({ windowOpen }),
  settingsOpen: false,
  setSettingsOpen: (settingsOpen) => set({ settingsOpen }),
}));
