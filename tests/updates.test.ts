import assert from "node:assert/strict";
import test from "node:test";
import { createUpdateStore } from "../src/stores/updates.ts";
import type { Offer, Progress } from "../src/services/updates.ts";

const offer = { version: "0.6.0", portable: false };

test("automatic checks stay silent when current or offline; manual checks show the result", async () => {
  for (const offline of [false, true]) {
    const store = createUpdateStore({
      async check() {
        if (offline) throw "Couldn’t check GitHub";
        return null;
      },
      async install() { assert.fail("unexpected installation"); },
    });
    await store.getState().check(true);
    assert.equal(store.getState().open, false);
    await store.getState().check();
    assert.equal(store.getState().open, true);
    assert.equal(store.getState().status.phase, offline ? "error" : "current");
    store.getState().dismiss();
    assert.equal(store.getState().open, false);
  }
});

test("checks never install; Later defers the exact offer until explicitly accepted", async () => {
  let checks = 0;
  const installs: string[] = [];
  const store = createUpdateStore({
    async check() { checks++; return offer; },
    async install(version) { installs.push(version); },
  });
  const { check, dismiss, install } = store.getState();
  await install();
  await check(true);
  assert.deepEqual(store.getState().status, { phase: "available", offer });
  assert.equal(store.getState().open, true);
  dismiss();
  await install();
  await check(true);
  assert.equal(store.getState().open, false);
  await check();
  assert.equal(checks, 1);
  assert.deepEqual(installs, []);
  await Promise.all([install(), install()]);
  assert.deepEqual(installs, [offer.version]);
});

test("concurrent manual and startup checks share one request", async () => {
  let finish!: (value: Offer | null) => void;
  let calls = 0;
  const store = createUpdateStore({
    async check() { calls++; return new Promise<Offer | null>((resolve) => { finish = resolve; }); },
    async install() { assert.fail("unexpected installation"); },
  });
  const first = store.getState().check(true);
  await store.getState().check();
  assert.equal(store.getState().status.phase, "checking");
  assert.equal(store.getState().open, true);
  assert.equal(calls, 1);
  finish(null);
  await first;
  assert.equal(store.getState().status.phase, "current");
});

test("progress handles unknown totals and verification failure requires fresh consent", async () => {
  const events: Progress[] = [
    { phase: "downloading", received: 40, total: null },
    { phase: "downloading", received: 70, total: 100 },
    { phase: "verifying" },
  ];
  let attempts = 0;
  const store = createUpdateStore({
    async check() { return { ...offer, portable: true }; },
    async install(_, progress) {
      attempts++;
      for (const event of events) {
        progress(event);
        assert.deepEqual(store.getState().status, event);
      }
      if (attempts === 1) throw "Update verification failed";
      progress({ phase: "installing" });
    },
  });
  const { check, install } = store.getState();
  await check();
  await install();
  assert.deepEqual(store.getState().status, { phase: "error", message: "Update verification failed" });
  await install();
  await check();
  assert.equal(attempts, 1);
  await install();
  assert.equal(store.getState().status.phase, "installing");
});
