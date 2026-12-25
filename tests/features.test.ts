import assert from "node:assert/strict";
import { test } from "node:test";
import { eventsOn } from "../src/services/agenda.ts";
import { dominantHue } from "../src/services/coverColor.ts";
import { shortcutFrom, type Settings } from "../src/services/settings.ts";
import { colorIn, linkIn } from "../src/services/smartClip.ts";
import { createSettingsStore } from "../src/stores/settings.ts";

const feed = (...events: string[]) =>
  [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    ...events.flatMap((event) => ["BEGIN:VEVENT", ...event.split("|"), "END:VEVENT"]),
    "END:VCALENDAR",
  ].join("\r\n");
const day = (d: number) => new Date(2026, 5, d);
const titles = (text: string, d: number) => eventsOn(text, day(d)).map((event) => event.title);

test("today's events include all-day and overnight ones, in order, without cancelled ones", () => {
  const text = feed(
    "UID:a|SUMMARY:Late|DTSTART:20260610T150000|DTEND:20260610T160000",
    "UID:b|SUMMARY:Early|DTSTART:20260610T090000|DTEND:20260610T100000",
    "UID:c|SUMMARY:Holiday|DTSTART;VALUE=DATE:20260610|DTEND;VALUE=DATE:20260611",
    "UID:d|SUMMARY:Overnight|DTSTART:20260609T230000|DTEND:20260610T010000",
    "UID:e|SUMMARY:Off|STATUS:CANCELLED|DTSTART:20260610T120000|DTEND:20260610T130000",
  );
  assert.deepEqual(titles(text, 10), ["Holiday", "Overnight", "Early", "Late"]);
  assert.deepEqual(titles(text, 11), []);
});

test("repeating events follow skipped, moved and ended occurrences", () => {
  const text = feed(
    "UID:s|SUMMARY:Standup|DTSTART:20260608T090000|DTEND:20260608T091500|RRULE:FREQ=DAILY;COUNT=5|EXDATE:20260609T090000",
    "UID:s|SUMMARY:Standup moved|RECURRENCE-ID:20260610T090000|DTSTART:20260611T140000|DTEND:20260611T141500",
  );
  assert.deepEqual(titles(text, 8), ["Standup"]);
  assert.deepEqual(titles(text, 9), []);
  assert.deepEqual(titles(text, 10), []);
  assert.deepEqual(titles(text, 11), ["Standup", "Standup moved"]);
  assert.deepEqual(titles(text, 12), ["Standup"]);
  assert.deepEqual(titles(text, 13), []);
});

test("events in another time zone land at the right moment", () => {
  const [event] = eventsOn(
    feed("UID:z|SUMMARY:Call|DTSTART:20260610T120000Z|DTEND:20260610T130000Z"),
    new Date(Date.UTC(2026, 5, 10, 12)),
  );
  assert.equal(event.start.getTime(), Date.UTC(2026, 5, 10, 12));
});

test("only whole-clip web links and colors get extras", () => {
  assert.equal(linkIn(" https://example.com/a?b=1 "), "https://example.com/a?b=1");
  for (const text of ["see https://example.com", "javascript:alert(1)", "file:///c:/a.exe", "https://"]) {
    assert.equal(linkIn(text), null, text);
  }
  for (const text of ["#fff", "#1F1A26", "#1f1a26cc", "rgb(1, 2, 3)", "hsl(20deg 50% 50% / 0.5)"]) {
    assert.equal(colorIn(text), text);
  }
  for (const text of ["#12345", "#facade is nice", "rgb(1,2)", "red", "url(#fff)"]) {
    assert.equal(colorIn(text), null, text);
  }
});

test("covers give their standout hue, and grey ones none", () => {
  const fill = (...rgb: number[]) => Array.from({ length: 200 }, () => [...rgb, 255]).flat();
  assert.equal(dominantHue(fill(128, 128, 128)), null);
  assert.ok(Math.abs(dominantHue(fill(255, 0, 0))! - 29) < 2);
  assert.ok(Math.abs(dominantHue([...fill(40, 40, 40), ...fill(0, 0, 255)])! - 264) < 2);
});

test("shortcuts need Ctrl or Alt with a usable key", () => {
  const press = (code: string, ...keys: string[]) =>
    shortcutFrom({
      code,
      ctrlKey: keys.includes("ctrl"),
      altKey: keys.includes("alt"),
      shiftKey: keys.includes("shift"),
      metaKey: keys.includes("meta"),
    });
  assert.equal(press("KeyN", "ctrl", "shift"), "Ctrl+Shift+N");
  assert.equal(press("F12", "alt"), "Alt+F12");
  assert.equal(press("KeyN", "shift"), null);
  assert.equal(press("ControlLeft", "ctrl"), null);
  assert.equal(press("KeyN", "ctrl", "meta"), null);
});

test("quick setting changes build on each other and failures keep the old value", async () => {
  const start: Settings = {
    historyLimit: 100,
    ignoredApps: [],
    remindMinutes: 10,
    calendarUrl: null,
    coverColors: true,
  };
  let fail = false;
  const store = createSettingsStore({
    get: async () => ({ settings: start, shortcut: "Ctrl+Shift+N" }),
    set: async (settings) => {
      if (fail) throw "nope";
      return settings;
    },
    setShortcut: async () => {},
  });
  assert.match((await store.getState().save({ coverColors: false }))!, /aren’t loaded/);
  await store.getState().load();
  await Promise.all([
    store.getState().save({ coverColors: false }),
    store.getState().save({ historyLimit: 250 }),
  ]);
  assert.deepEqual(store.getState().settings, { ...start, coverColors: false, historyLimit: 250 });
  fail = true;
  assert.equal(await store.getState().save({ coverColors: true }), "nope");
  assert.equal(store.getState().settings?.coverColors, false);
});
