import { create } from "zustand";
import { imageClips, type ImageClip } from "../services/clipboard.ts";

export function filterImages(entries: ImageClip[], query: string) {
  const needle = query.trim().toLowerCase();
  if (!needle) return entries;
  return entries.filter(({ source, appName }) =>
    source?.toLowerCase().includes(needle) || appName?.toLowerCase().includes(needle),
  );
}

interface ImageState {
  entries: ImageClip[];
  error: string | null;
  copying: boolean;
  refresh: () => Promise<void>;
  change: (action: "pin" | "remove", id: number) => Promise<void>;
  clear: () => Promise<void>;
  copy: (id: number) => Promise<boolean>;
  release: () => void;
}

export function createImageStore(api = imageClips) {
  // A delayed list response must never restore a removed or evicted image.
  let revision = 0;
  return create<ImageState>((set, get) => ({
    entries: [],
    error: null,
    copying: false,
    async refresh() {
      const request = ++revision;
      try {
        const entries = await api.list();
        if (request === revision) set({ entries, error: null });
      } catch {
        if (request === revision) set({ error: "Couldn’t load images." });
      }
    },
    async change(action, id) {
      try {
        await api[action](id);
        await get().refresh();
      } catch {
        set({ error: "Couldn’t update this image." });
      }
    },
    async copy(id) {
      if (get().copying) return false;
      set({ copying: true, error: null });
      try {
        await api.copy(id);
        return true;
      } catch {
        set({ error: "Couldn’t copy the image. Try again." });
        return false;
      } finally {
        set({ copying: false });
      }
    },
    async clear() {
      try {
        await api.clear();
        await get().refresh();
      } catch {
        set({ error: "Couldn’t clear images." });
      }
    },
    release() {
      revision++;
      set({ entries: [], error: null });
    },
  }));
}

export const useImageStore = createImageStore();
