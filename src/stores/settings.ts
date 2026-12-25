import { create } from "zustand";
import { settingsApi, type Settings } from "../services/settings.ts";

interface SettingsStore {
  /** Null until loaded, so defaults are never shown or saved by mistake. */
  settings: Settings | null;
  shortcut: string;
  load: () => Promise<void>;
  /** Resolves to an error message, or null when saved. */
  save: (patch: Partial<Settings>) => Promise<string | null>;
  saveShortcut: (value: string) => Promise<string | null>;
}

export function createSettingsStore(api = settingsApi) {
  // One save at a time, each built on the last, so quick changes don't undo
  // each other.
  let queue: Promise<unknown> = Promise.resolve();
  return create<SettingsStore>((set, get) => ({
    settings: null,
    shortcut: "",
    async load() {
      try {
        set(await api.get());
      } catch {
        // Stay unloaded; the settings screen says so.
      }
    },
    save(patch) {
      const result = queue.then(async () => {
        const current = get().settings;
        if (!current) return "Settings aren’t loaded. Reopen Nook and try again.";
        try {
          set({ settings: await api.set({ ...current, ...patch }) });
          return null;
        } catch (error) {
          return String(error);
        }
      });
      queue = result;
      return result;
    },
    async saveShortcut(value) {
      try {
        await api.setShortcut(value);
        set({ shortcut: value });
        return null;
      } catch (error) {
        return String(error);
      }
    },
  }));
}

export const useSettings = createSettingsStore();
