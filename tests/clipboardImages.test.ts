import assert from "node:assert/strict";
import test from "node:test";
import { useClipboardStore } from "../src/stores/clipboard.ts";
import { createImageStore, filterImages } from "../src/stores/clipboardImages.ts";
import { imageClips, type ImageClip } from "../src/services/clipboard.ts";

const clip: ImageClip = {
  id: 42, appName: null, source: "SnippingTool", pinned: false,
  thumbnail: "data:image/png;base64,AA==", capturedAtMs: 100,
  width: 1920, height: 1080,
};

test("image search matches titles and app names without changing order or excluding legacy labels", () => {
  const tab = { ...clip, source: "Pinterest board", appName: "Chrome", pinned: true };
  const doc = { ...clip, source: "Design Board", appName: "Paint" };
  const unknown = { ...clip, source: null };
  const rows = [tab, doc, clip, unknown];
  assert.deepEqual(filterImages(rows, "  bOAr  "), [tab, doc]);
  assert.deepEqual(filterImages(rows, "Inter"), [tab]);
  assert.deepEqual(filterImages(rows, "HRO"), [tab]);
  assert.deepEqual(filterImages(rows, "snip"), [clip]);
  assert.deepEqual(filterImages(rows, "absent"), []);
  assert.equal(filterImages(rows, "  "), rows);
});

test("switching categories and clearing images leaves text history and pins intact", async () => {
  const text = useClipboardStore.getState();
  text.applyEntries([{ id: "42", content: "Text", capturedAt: new Date(0).toISOString(), pinned: true }]);
  let items = [clip];
  const images = createImageStore({
    ...imageClips,
    list: async () => items,
    clear: async () => { items = []; },
  });
  assert.equal(text.category, "text");
  text.setCategory("images");
  assert.equal(useClipboardStore.getState().category, "images");
  await images.getState().refresh();
  assert.equal(images.getState().entries.length, 1);
  await images.getState().clear();
  assert.deepEqual(images.getState().entries, []);
  text.setCategory("text");
  assert.equal(useClipboardStore.getState().entries[0].content, "Text");
  assert.equal(useClipboardStore.getState().entries[0].pinned, true);
  text.clear();
});

test("image pin, copy-back and delete use the original id without appending copies", async () => {
  let items = [clip];
  const copies: number[] = [];
  const store = createImageStore({
    ...imageClips,
    list: async () => items,
    copy: async (id) => { copies.push(id); },
    pin: async (id) => { items = items.map((item) => item.id === id ? { ...item, pinned: !item.pinned } : item); },
    remove: async (id) => { items = items.filter((item) => item.id !== id); },
  });
  const { refresh, change, copy } = store.getState();
  await refresh();
  await change("pin", clip.id);
  assert.equal(store.getState().entries[0].pinned, true);
  assert.deepEqual(await Promise.all([copy(clip.id), copy(clip.id)]), [true, false]);
  assert.deepEqual(copies, [clip.id]);
  assert.equal(store.getState().entries.length, 1);
  await change("remove", clip.id);
  assert.deepEqual(store.getState().entries, []);
});

test("late requests cannot restore deleted images or retain thumbnails after leaving Images", async () => {
  let resolve!: (items: ImageClip[]) => void;
  const store = createImageStore({
    ...imageClips,
    list: () => new Promise((done) => { resolve = done; }),
  });
  const { refresh, release } = store.getState();
  const first = refresh();
  const stale = resolve;
  const second = refresh();
  resolve([]);
  await second;
  stale([clip]);
  await first;
  assert.deepEqual(store.getState().entries, []);
  const last = refresh();
  release();
  resolve([clip]);
  await last;
  assert.deepEqual(store.getState().entries, []);
});

test("copy failure unlocks the action without losing image history", async () => {
  const store = createImageStore({
    ...imageClips, list: async () => [clip],
    copy: async () => { throw new Error("Clipboard busy"); },
  });
  await store.getState().refresh();
  assert.equal(await store.getState().copy(clip.id), false);
  assert.equal(store.getState().copying, false);
  assert.ok(store.getState().error);
  assert.equal(store.getState().entries.length, 1);
});
