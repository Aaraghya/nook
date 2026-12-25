import ICAL from "ical.js";

export interface AgendaEvent {
  id: string;
  title: string;
  start: Date;
  end: Date;
  allDay: boolean;
  location: string | null;
}

/** A damaged feed must not be able to spin on an endless rule. */
const MAX_OCCURRENCES = 50_000;

/** Events from an iCal feed that touch the given local day, in start order. */
export function eventsOn(feed: string, day: Date): AgendaEvent[] {
  const from = new Date(day.getFullYear(), day.getMonth(), day.getDate());
  const to = new Date(day.getFullYear(), day.getMonth(), day.getDate() + 1);
  const calendar = new ICAL.Component(ICAL.parse(feed));
  for (const zone of calendar.getAllSubcomponents("vtimezone")) {
    ICAL.TimezoneService.register(zone);
  }

  const events = calendar
    .getAllSubcomponents("vevent")
    .map((component) => new ICAL.Event(component));
  // A changed occurrence is its own VEVENT that replaces the one its series
  // would produce, possibly on another day.
  const replaced = new Set(
    events
      .filter((event) => event.isRecurrenceException())
      .map((event) => `${event.uid} ${event.recurrenceId.toJSDate().getTime()}`),
  );

  const found: AgendaEvent[] = [];
  const add = (event: ICAL.Event, start: Date, end: Date) => {
    const touches = start < to && (end > from || (start >= from && end <= start));
    if (!touches || event.component.getFirstPropertyValue("status") === "CANCELLED") return;
    found.push({
      id: `${event.uid} ${start.getTime()}`,
      title: event.summary || "Busy",
      start,
      end,
      allDay: event.startDate.isDate,
      location: event.location || null,
    });
  };

  for (const event of events) {
    if (!event.isRecurring()) {
      add(event, event.startDate.toJSDate(), event.endDate.toJSDate());
      continue;
    }
    const occurrences = event.iterator();
    for (let count = 0; count < MAX_OCCURRENCES; count += 1) {
      const next = occurrences.next();
      if (!next) break;
      const start = next.toJSDate();
      if (start >= to) break;
      if (replaced.has(`${event.uid} ${start.getTime()}`)) continue;
      const end = next.clone();
      end.addDuration(event.duration);
      add(event, start, end.toJSDate());
    }
  }
  return found.sort(
    (a, b) => Number(b.allDay) - Number(a.allDay) || a.start.getTime() - b.start.getTime(),
  );
}
