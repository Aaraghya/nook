import { invoke } from "@tauri-apps/api/core";
import { eventsOn, type AgendaEvent } from "./agenda.ts";
import {
  parseCalendarInput,
  parseEventText,
  toEventDraft,
  toGCalUtc,
  type CalendarEventDraft,
  type ParseResult,
  type ParsedEvent,
} from "./calendarParser.ts";

export {
  parseCalendarInput,
  parseEventText,
  toEventDraft,
  toGCalUtc,
  type CalendarEventDraft,
  type ParseResult,
  type ParsedEvent,
};

export function openCalendarEvent(draft: CalendarEventDraft): Promise<void> {
  return invoke("calendar_open_event", { draft });
}

export interface CalendarEntryRecord {
  id: string;
  input: string;
  phase: "edit" | "preview";
  createdAtMs: number;
  updatedAtMs: number;
}

export function fetchCalendarEntries(): Promise<CalendarEntryRecord[]> {
  return invoke<CalendarEntryRecord[]>("calendar_get_entries");
}

export function saveCalendarEntry(entry: {
  id: string;
  input: string;
  phase: "edit" | "preview";
}): Promise<void> {
  return invoke("calendar_save_entry", { entry });
}

export function deleteCalendarEntry(id: string): Promise<void> {
  return invoke("calendar_delete_entry", { id });
}

export function clearCalendarEntries(): Promise<void> {
  return invoke("calendar_clear_entries");
}

export interface Reminder {
  id: string;
  title: string;
  startMs: number;
}

export function fetchReminders(): Promise<Reminder[]> {
  return invoke<Reminder[]>("reminders_get");
}

export function setReminder(id: string, title: string, start: Date): Promise<void> {
  return invoke("reminder_set", { id, title, startMs: start.getTime() });
}

export function removeReminder(id: string): Promise<void> {
  return invoke("reminder_delete", { id });
}

/** Null when no calendar address is set. */
export async function fetchTodaysEvents(): Promise<AgendaEvent[] | null> {
  const feed = await invoke<string | null>("calendar_feed");
  if (feed === null) return null;
  try {
    return eventsOn(feed, new Date());
  } catch {
    throw "Google sent a calendar Nook can’t read.";
  }
}
