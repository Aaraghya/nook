import {
  AlertCircle,
  ExternalLink,
  Pencil,
  Plus,
} from "lucide-react";
import { AnimatePresence, motion } from "framer-motion";
import { useEffect, useRef, useState } from "react";
import {
  MAX_CALENDAR_ENTRIES,
  useCalendarStore,
  type CalendarEntry,
} from "../../stores/calendar";
import { Button } from "../common/Button";
import { DeleteButton } from "../common/DeleteButton";
import { Agenda } from "./Agenda";
import { IconButton } from "../common/IconButton";
import { Expand, SPRING } from "../common/Motion";

const DAY_MS = 86_400_000;
const DELETE_ARM_MS = 3000;

function formatDayLabel(date: Date): string {
  const today = new Date();
  const startToday = new Date(
    today.getFullYear(),
    today.getMonth(),
    today.getDate(),
  );
  const startDay = new Date(
    date.getFullYear(),
    date.getMonth(),
    date.getDate(),
  );
  const diffDays = Math.round(
    (startDay.getTime() - startToday.getTime()) / DAY_MS,
  );
  const formatted = date.toLocaleDateString([], {
    weekday: "short",
    month: "short",
    day: "numeric",
  });
  if (diffDays === 0) return `Today, ${formatted}`;
  if (diffDays === 1) return `Tomorrow, ${formatted}`;
  return date.toLocaleDateString([], {
    weekday: "long",
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

function formatTime(date: Date): string {
  return date.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

function formatTimeRange(start: Date, end: Date): string {
  return `${formatTime(start)} – ${formatTime(end)}`;
}

/** Arch-shaped date tile. Decorative: the full date is always in text beside it. */
function DateArch({ date, large = false }: { date?: Date; large?: boolean }) {
  return (
    <motion.span
      aria-hidden
      initial={{ scale: 0 }}
      animate={{ scale: 1 }}
      transition={SPRING}
      className={`arch origin-bottom flex shrink-0 flex-col items-center justify-end font-display leading-none ${
        large ? "h-[84px] w-[68px] pb-2.5" : "h-[50px] w-10 pb-1.5"
      } ${date ? "lamplight text-soot" : "bg-raised text-ink-muted"}`}
    >
      {date ? (
        <>
          <span className={`font-medium ${large ? "text-[13px]" : "text-[11px]"}`}>
            {date.toLocaleDateString([], { weekday: "short" })}
          </span>
          <span className={`font-bold ${large ? "text-[32px]" : "text-xl"}`}>
            {date.getDate()}
          </span>
        </>
      ) : (
        <span className={large ? "text-[32px]" : "text-xl"}>?</span>
      )}
    </motion.span>
  );
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") {
    return true;
  }
  return target.isContentEditable;
}

export function CalendarPanel() {
  const entries = useCalendarStore((s) => s.entries);
  const activeId = useCalendarStore((s) => s.activeId);
  const focusNonce = useCalendarStore((s) => s.focusNonce);
  const entryLimitError = useCalendarStore((s) => s.entryLimitError);
  const hydrated = useCalendarStore((s) => s.hydrated);
  const loadEntries = useCalendarStore((s) => s.loadEntries);
  const addEntry = useCalendarStore((s) => s.addEntry);
  const selectEntry = useCalendarStore((s) => s.selectEntry);
  const collapseEntry = useCalendarStore((s) => s.collapseEntry);
  const setInput = useCalendarStore((s) => s.setInput);
  const previewEntry = useCalendarStore((s) => s.previewEntry);
  const backToEdit = useCalendarStore((s) => s.backToEdit);
  const deleteEntry = useCalendarStore((s) => s.deleteEntry);
  const openInBrowser = useCalendarStore((s) => s.openInBrowser);

  const [armedDeleteId, setArmedDeleteId] = useState<string | null>(null);
  const armTimerRef = useRef<number | null>(null);
  const textareaRefs = useRef<Record<string, HTMLTextAreaElement | null>>({});
  const previewCardRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const activeSectionRef = useRef<HTMLElement | null>(null);

  const activeEntry = entries.find((entry) => entry.id === activeId);

  useEffect(() => {
    void loadEntries();
  }, [loadEntries]);

  useEffect(() => {
    return () => {
      if (armTimerRef.current !== null) {
        window.clearTimeout(armTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!activeEntry) return;
    if (activeEntry.phase === "edit") {
      textareaRefs.current[activeEntry.id]?.focus();
    } else {
      previewCardRefs.current[activeEntry.id]?.focus();
    }
  }, [activeId, activeEntry?.phase, focusNonce, hydrated]);

  useEffect(() => {
    if (activeEntry?.phase !== "preview") return;
    const handlePointerDown = (event: PointerEvent) => {
      if (activeSectionRef.current?.contains(event.target as Node)) return;
      collapseEntry();
    };
    document.addEventListener("pointerdown", handlePointerDown);
    return () => document.removeEventListener("pointerdown", handlePointerDown);
  }, [activeEntry?.id, activeEntry?.phase, collapseEntry]);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.repeat || event.isComposing) return;
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      if (!event.shiftKey) return;
      const isPlusCombo =
        event.key === "+" ||
        event.code === "Equal" ||
        event.code === "NumpadAdd";
      if (!isPlusCombo) return;
      if (isEditableTarget(event.target)) return;
      event.preventDefault();
      event.stopPropagation();
      addEntry();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [addEntry]);

  const disarmDelete = () => {
    setArmedDeleteId(null);
    if (armTimerRef.current !== null) {
      window.clearTimeout(armTimerRef.current);
      armTimerRef.current = null;
    }
  };

  const handleDeleteClick = (entry: CalendarEntry) => {
    if (entry.input.trim() === "") {
      disarmDelete();
      deleteEntry(entry.id);
      return;
    }
    if (armedDeleteId === entry.id) {
      disarmDelete();
      deleteEntry(entry.id);
      return;
    }
    setArmedDeleteId(entry.id);
    if (armTimerRef.current !== null) {
      window.clearTimeout(armTimerRef.current);
    }
    armTimerRef.current = window.setTimeout(() => {
      setArmedDeleteId(null);
      armTimerRef.current = null;
    }, DELETE_ARM_MS);
  };

  return (
    <div className="flex h-full min-h-0 flex-col gap-2.5">
      <header className="flex shrink-0 items-center justify-between gap-2">
        <h2 className="sr-only">Calendar</h2>
        {entryLimitError !== null ? (
          <p role="alert" className="text-[13px] leading-snug text-danger">
            {entryLimitError}
          </p>
        ) : (
          <p className="text-[13px] text-ink-secondary">
            {entries.length} of {MAX_CALENDAR_ENTRIES} entries
          </p>
        )}
        <Button
          variant="ghost"
          onClick={() => addEntry()}
          title="Add calendar entry (Shift + +)"
          className="-mr-3 shrink-0"
        >
          <Plus size={15} strokeWidth={2.25} className="text-lamp" />
          Add entry
        </Button>
      </header>

      <div className="-mx-1 min-h-0 flex-1 overflow-y-auto px-1">
        <Agenda />
        {/* Wait for saved entries, so the placeholder doesn't open and shut first. */}
        <AnimatePresence>
        {hydrated && entries.map((entry, index) => {
          const isActive = entry.id === activeEntry?.id;
          const label = `Entry ${index + 1}`;
          const isArmed = armedDeleteId === entry.id;

          if (!isActive) {
            return (
              <Expand key={entry.id}>
                <article
                  onClick={() => selectEntry(entry.id)}
                  className="mb-1.5 flex cursor-pointer items-center gap-3 rounded-control bg-elevated p-2.5 hover:bg-raised"
                >
                  <DateArch date={entry.parsed?.start} />
                  <button
                    type="button"
                    className="focus-lamp min-w-0 flex-1 cursor-pointer rounded-sm text-left"
                  >
                    <span className="block truncate text-[15px] leading-tight font-semibold">
                      {entry.parsed?.title ?? (entry.input.trim() || "Empty entry")}
                    </span>
                    <span
                      className={`mt-0.5 block truncate text-[13px] ${
                        entry.parseError !== null ? "text-danger" : "text-ink-secondary"
                      }`}
                    >
                      {entry.parsed !== null
                        ? `${formatDayLabel(entry.parsed.start)}, ${formatTime(entry.parsed.start)}`
                        : (entry.parseError ?? "Click to write one")}
                    </span>
                  </button>
                  <DeleteButton
                    label={label}
                    armed={isArmed}
                    onClick={(event) => {
                      event.stopPropagation();
                      handleDeleteClick(entry);
                    }}
                  />
                </article>
              </Expand>
            );
          }

          return (
            <Expand key={entry.id}>
              <section
                aria-label={label}
                ref={isActive ? activeSectionRef : undefined}
                className="relative mb-1.5 flex flex-col gap-3 overflow-x-clip rounded-card bg-elevated p-3.5"
              >
                <div className="absolute top-2.5 right-2.5 z-10">
                  <DeleteButton
                    label={label}
                    armed={isArmed}
                    onClick={() => handleDeleteClick(entry)}
                  />
                </div>

                {entry.phase === "preview" ? (
                  <motion.div
                    key="preview"
                    initial={{ x: "110%" }}
                    animate={{ x: 0 }}
                    transition={SPRING}
                    ref={(node) => {
                      previewCardRefs.current[entry.id] = node;
                    }}
                    tabIndex={-1}
                    onKeyDown={(event) => {
                      if (
                        event.key === "Enter" &&
                        !event.shiftKey &&
                        entry.parsed !== null &&
                        entry.parseError === null
                      ) {
                        event.preventDefault();
                        void openInBrowser(entry.id);
                      } else if (
                        (event.key === "Enter" && event.shiftKey) ||
                        event.key === "Escape"
                      ) {
                        event.preventDefault();
                        if (isArmed) {
                          disarmDelete();
                        } else {
                          backToEdit(entry.id);
                        }
                      }
                    }}
                    className="flex flex-col gap-3 outline-none"
                  >
                    {entry.parseError !== null || entry.parsed === null ? (
                      <div className="flex items-start gap-2 pr-8 text-danger">
                        <AlertCircle size={17} className="mt-0.5 shrink-0" />
                        <div className="min-w-0">
                          <p className="text-[15px] leading-snug font-medium">
                            {entry.parseError ?? "Could not parse event details."}
                          </p>
                          <p className="mt-1 truncate text-[13px] text-ink-secondary">
                            {entry.input.trim()}
                          </p>
                        </div>
                      </div>
                    ) : (
                      <div className="flex items-end gap-3.5">
                        <DateArch large date={entry.parsed.start} />
                        <div className="min-w-0 flex-1">
                          <h3 className="line-clamp-2 pr-8 font-display text-xl leading-tight font-semibold break-words">
                            {entry.parsed.title}
                          </h3>
                          <div className="mt-1 text-[13px] leading-snug break-words text-ink-secondary">
                            <p>{formatDayLabel(entry.parsed.start)}</p>
                            <p>{formatTimeRange(entry.parsed.start, entry.parsed.end)}</p>
                            {entry.parsed.location !== null && <p>At {entry.parsed.location}</p>}
                          </div>
                        </div>
                      </div>
                    )}

                    {entry.submitError !== null && (
                      <p role="alert" className="text-[13px] text-danger">{entry.submitError}</p>
                    )}

                    <div className="flex items-center gap-2">
                      <Button
                        disabled={entry.parseError !== null || entry.parsed === null}
                        onClick={() => void openInBrowser(entry.id)}
                        className="flex-1"
                      >
                        <ExternalLink size={15} />
                        Open in Google Calendar
                      </Button>
                      <IconButton
                        label={`Edit ${label}`}
                        title="Edit (Esc)"
                        onClick={() => backToEdit(entry.id)}
                      >
                        <Pencil size={15} strokeWidth={1.75} />
                      </IconButton>
                    </div>
                  </motion.div>
                ) : (
                  <motion.div
                    key="edit"
                    initial={{ x: "-110%" }}
                    animate={{ x: 0 }}
                    transition={SPRING}
                    className="flex flex-col gap-3"
                  >
                    <textarea
                      ref={(node) => {
                        textareaRefs.current[entry.id] = node;
                      }}
                      aria-label={label}
                      value={entry.input}
                      placeholder="Try “lunch with mom tomorrow at 2pm at the diner”"
                      onChange={(event) => {
                        if (isArmed) disarmDelete();
                        setInput(entry.id, event.target.value);
                      }}
                      onKeyDown={(event) => {
                        if (event.key === "Enter" && !event.shiftKey) {
                          event.preventDefault();
                          previewEntry(entry.id);
                        } else if (event.key === "Escape") {
                          if (isArmed) {
                            disarmDelete();
                          } else {
                            setInput(entry.id, "");
                          }
                        }
                      }}
                      className="min-h-[72px] resize-none bg-transparent pr-8 font-display text-lg leading-snug text-ink caret-lamp outline-none placeholder:text-ink-muted"
                    />

                    {entry.input.trim() !== "" && (
                      <div className="flex items-center justify-between gap-2">
                        {entry.parseError !== null ? (
                          <p className="flex min-w-0 flex-1 items-center gap-1.5 text-[13px] text-danger">
                            <AlertCircle size={15} className="shrink-0" />
                            <span>{entry.parseError}</span>
                          </p>
                        ) : entry.parsed !== null ? (
                          <p className="min-w-0 flex-1 text-[13px] leading-snug text-ink-secondary">
                            {formatDayLabel(entry.parsed.start)}
                            <br />
                            {formatTimeRange(entry.parsed.start, entry.parsed.end)}
                          </p>
                        ) : (
                          <span />
                        )}
                        <Button className="shrink-0" onClick={() => previewEntry(entry.id)}>
                          Preview
                        </Button>
                      </div>
                    )}
                  </motion.div>
                )}
              </section>
            </Expand>
          );
        })}
        </AnimatePresence>
      </div>

      <p className="shrink-0 text-xs text-ink-muted">
        Enter to preview, Shift+Enter for a new line
      </p>
    </div>
  );
}
