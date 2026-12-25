import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { create } from "zustand";

interface Status {
  paused: boolean;
  /** Empty when turned off. */
  shortcut: string;
  /** False when another app holds the shortcut. */
  available: boolean;
  revision: number;
}

interface CaptureStore {
  status: Status | null;
  error: string | null;
  subscribe: () => () => void;
  toggle: () => Promise<void>;
  /** Resolves to an error message, or null when saved. */
  setShortcut: (key: string) => Promise<string | null>;
}

/** Clipboard pause. Rust owns it, since the tray and a shortcut change it too. */
export const useCapture = create<CaptureStore>((set) => ({
  status: null,
  error: null,
  subscribe() {
    let active = true;
    const receive = (next: Status) => {
      if (!active) return;
      set(({ status }) =>
        !status || status.revision <= next.revision ? { status: next, error: null } : {},
      );
    };
    const changed = listen<Status>("capture:changed", (event) => receive(event.payload));
    const failed = listen<string>("capture:error", (event) => set({ error: event.payload }));
    changed
      .then(() => invoke<Status>("capture_status"))
      .then(receive)
      .catch(() => set({ error: "Couldn’t read clipboard capture status." }));
    return () => {
      active = false;
      void changed.then((stop) => stop());
      void failed.then((stop) => stop());
    };
  },
  async toggle() {
    try {
      await invoke("toggle_capture");
    } catch (error) {
      set({ error: String(error) });
    }
  },
  async setShortcut(key) {
    try {
      await invoke("set_capture_shortcut", { key });
      return null;
    } catch (error) {
      return String(error);
    }
  },
}));
