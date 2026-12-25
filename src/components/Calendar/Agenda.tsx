import { listen } from "@tauri-apps/api/event";
import { Bell, X } from "lucide-react";
import { AnimatePresence } from "framer-motion";
import { useEffect, useState } from "react";
import type { AgendaEvent } from "../../services/agenda";
import { fetchReminders, fetchTodaysEvents, removeReminder, type Reminder } from "../../services/calendar";
import { useCalendarStore } from "../../stores/calendar";
import { useSettings } from "../../stores/settings";
import { useUiStore } from "../../stores/ui";
import { IconButton } from "../common/IconButton";
import { Expand } from "../common/Motion";

const REFRESH_MS = 10 * 60_000;

const time = (date: Date) =>
  date.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });

/** Today's Google events, then reminders whose entry has left the list. */
export function Agenda() {
  const url = useSettings((s) => s.settings?.calendarUrl ?? null);
  const windowOpen = useUiStore((s) => s.windowOpen);
  const entries = useCalendarStore((s) => s.entries);
  const [events, setEvents] = useState<AgendaEvent[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reminders, setReminders] = useState<Reminder[]>([]);

  useEffect(() => {
    if (!url) {
      setEvents(null);
      setError(null);
      return;
    }
    if (!windowOpen) return;
    let active = true;
    const refresh = () =>
      fetchTodaysEvents()
        .then((next) => { if (active) { setEvents(next); setError(null); } })
        .catch((reason) => { if (active) setError(String(reason)); });
    void refresh();
    const timer = window.setInterval(refresh, REFRESH_MS);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [url, windowOpen]);

  useEffect(() => {
    let active = true;
    const refresh = () =>
      void fetchReminders().then((next) => { if (active) setReminders(next); }).catch(() => undefined);
    refresh();
    const subscription = listen("reminders:changed", refresh);
    return () => {
      active = false;
      void subscription.then((unlisten) => unlisten());
    };
  }, [entries]);

  const loose = reminders.filter(({ id }) => entries.every((entry) => entry.id !== id));

  return (
    <AnimatePresence initial={false}>
      {(events || error) && (
        <Expand key="today">
          <section aria-labelledby="today" className="mb-1.5 rounded-card bg-elevated px-3.5 py-3">
            <h3 id="today" className="font-display text-base font-semibold">Today</h3>
            {error ? (
              <p role="alert" className="mt-1 text-[13px] text-danger">{error}</p>
            ) : events?.length === 0 ? (
              <p className="mt-0.5 text-[13px] text-ink-secondary">Nothing on your Google Calendar</p>
            ) : (
              <ul className="mt-1.5 space-y-1.5">
                {events?.map((event) => (
                  <li
                    key={event.id}
                    className={`flex gap-3 text-[13px] leading-snug ${
                      !event.allDay && event.end < new Date() ? "text-ink-muted" : ""
                    }`}
                  >
                    <span className="w-16 shrink-0 tabular-nums text-ink-secondary">
                      {event.allDay ? "All day" : time(event.start)}
                    </span>
                    <span className="min-w-0 break-words">
                      <span className="font-semibold">{event.title}</span>
                      {event.location && (
                        <span className="block truncate text-ink-secondary">{event.location}</span>
                      )}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </Expand>
      )}
      {loose.map((reminder) => {
        const start = new Date(reminder.startMs);
        return (
          <Expand key={reminder.id}>
            <div className="mb-1.5 flex items-center gap-3 rounded-control bg-elevated py-2 pr-2 pl-3.5">
              <Bell size={16} className="shrink-0 text-lamp" aria-label="Reminder" />
              <p className="min-w-0 flex-1 text-[13px] leading-snug">
                <span className="block truncate font-semibold">{reminder.title}</span>
                <span className="text-ink-secondary">
                  {start.toLocaleDateString([], { weekday: "short", month: "short", day: "numeric" })},{" "}
                  {time(start)}
                </span>
              </p>
              <IconButton
                label={`Cancel reminder for ${reminder.title}`}
                size="sm"
                className="hover:bg-ink/10"
                onClick={() => {
                  void removeReminder(reminder.id)
                    .then(fetchReminders)
                    .then(setReminders)
                    .catch(() => undefined);
                }}
              >
                <X size={15} />
              </IconButton>
            </div>
          </Expand>
        );
      })}
    </AnimatePresence>
  );
}
