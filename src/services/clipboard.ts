import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import type { ClipboardEntry } from "../types";

interface ClipboardEntryPayload {
  id: string;
  content: string;
  capturedAtMs: number;
  pinned: boolean;
}

function toEntry(payload: ClipboardEntryPayload): ClipboardEntry {
  return {
    id: payload.id,
    content: payload.content,
    capturedAt: new Date(payload.capturedAtMs).toISOString(),
    pinned: payload.pinned,
  };
}

export function fetchClipboardEntries(): Promise<ClipboardEntry[]> {
  return invoke<ClipboardEntryPayload[]>("clipboard_get_entries").then(
    (entries) => entries.map(toEntry),
  );
}

export function subscribeClipboardNew(
  handler: (entry: ClipboardEntry) => void,
): Promise<UnlistenFn> {
  return listen<ClipboardEntryPayload>("clipboard:new", (event) =>
    handler(toEntry(event.payload)),
  );
}

export function copyClipboardEntry(id: string): Promise<void> {
  return invoke("clipboard_copy", { id });
}

/** Close Nook and paste what was just copied into the app you came from. */
export function pasteToPreviousApp(): Promise<void> {
  return invoke("clipboard_paste");
}

export function openLink(url: string): Promise<void> {
  return invoke("clipboard_open_link", { url });
}

export interface Snippet {
  id: number;
  name: string;
  content: string;
}

export const snippets = {
  list: () => invoke<Snippet[]>("snippets_get"),
  save: (id: number | null, name: string, content: string) =>
    invoke<void>("snippet_save", { id, name, content }),
  remove: (id: number) => invoke<void>("snippet_delete", { id }),
  copy: (id: number) => invoke<void>("snippet_copy", { id }),
};

export function toggleClipboardEntryPin(id: string): Promise<void> {
  return invoke("clipboard_toggle_pin", { id });
}

export function deleteClipboardEntry(id: string): Promise<void> {
  return invoke("clipboard_delete", { id });
}

export function clearClipboardEntries(): Promise<void> {
  return invoke("clipboard_clear");
}

export interface ImageClip {
  id: number;
  thumbnail: string;
  width: number;
  height: number;
  source: string | null;
  appName: string | null;
  capturedAtMs: number;
  pinned: boolean;
}

export const imageClips = {
  list: () => invoke<ImageClip[]>("clipboard_images"),
  subscribe: (refresh: () => void) => listen("clipboard:images", refresh),
  preview: async (id: number) => {
    const bytes = await invoke<ArrayBuffer>("clipboard_preview_image", { id });
    return new Blob([bytes], { type: "image/png" });
  },
  copy: (id: number) => invoke<void>("clipboard_copy_image", { id }),
  copyText: (id: number) => invoke<void>("clipboard_image_text", { id }),
  pin: (id: number) => invoke<void>("clipboard_pin_image", { id }),
  remove: (id: number) => invoke<void>("clipboard_delete_image", { id }),
  clear: () => invoke<void>("clipboard_clear_images"),
};
