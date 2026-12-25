import { invoke } from "@tauri-apps/api/core";

export interface Settings {
  historyLimit: number;
  ignoredApps: string[];
  remindMinutes: number | null;
  calendarUrl: string | null;
  coverColors: boolean;
}

export const settingsApi = {
  get: () => invoke<{ settings: Settings; shortcut: string }>("settings_get"),
  set: (settings: Settings) => invoke<Settings>("settings_set", { settings }),
  setShortcut: (value: string) => invoke<void>("shortcut_set", { value }),
};

/** "Ctrl+Shift+N" from a key press, or null until a usable one is pressed. */
export function shortcutFrom(event: {
  ctrlKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
  metaKey: boolean;
  code: string;
}): string | null {
  const key = /^(?:Key([A-Z])|Digit(\d)|(F(?:[1-9]|1[0-2])))$/.exec(event.code);
  if (!key || event.metaKey || !(event.ctrlKey || event.altKey)) return null;
  return [
    event.ctrlKey && "Ctrl",
    event.altKey && "Alt",
    event.shiftKey && "Shift",
    key[1] ?? key[2] ?? key[3],
  ]
    .filter(Boolean)
    .join("+");
}
