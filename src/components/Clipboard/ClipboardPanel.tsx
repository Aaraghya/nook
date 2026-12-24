import { Check, ClipboardList, Copy, Pin, PinOff, Trash2 } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  copyClipboardEntry,
  deleteClipboardEntry,
  fetchClipboardEntries,
  subscribeClipboardNew,
  toggleClipboardEntryPin,
} from "../../services/clipboard";
import { sortClipboardEntries, useClipboardStore } from "../../stores/clipboard";
import { EmptyState } from "../common/EmptyState";
import { IconButton } from "../common/IconButton";
import { SearchInput } from "../common/SearchInput";
import { ImageHistory } from "./ImageHistory";

const COPY_FEEDBACK_MS = 1200;

export function ClipboardPanel() {
  const category = useClipboardStore((s) => s.category);
  const setCategory = useClipboardStore((s) => s.setCategory);
  const entries = useClipboardStore((s) => s.entries);
  const [query, setQuery] = useState("");
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const feedbackTimer = useRef<number | null>(null);

  useEffect(() => {
    let cancelled = false;
    const unsubs: Array<() => void> = [];

    fetchClipboardEntries().then((entries) => {
      if (!cancelled) useClipboardStore.getState().applyEntries(entries);
    });

    subscribeClipboardNew((entry) =>
      useClipboardStore.getState().applyNewEntry(entry),
    ).then((unlisten) => {
      if (cancelled) unlisten();
      else unsubs.push(unlisten);
    });

    return () => {
      cancelled = true;
      unsubs.forEach((unlisten) => unlisten());
      if (feedbackTimer.current !== null) {
        window.clearTimeout(feedbackTimer.current);
      }
    };
  }, []);

  const visibleEntries = useMemo(() => {
    const needle = query.trim().toLowerCase();
    const sorted = sortClipboardEntries(entries);
    if (needle === "") return sorted;
    return sorted.filter((entry) =>
      entry.content.toLowerCase().includes(needle),
    );
  }, [entries, query]);

  const handleCopy = (id: string) => {
    copyClipboardEntry(id)
      .then(() => {
        setCopiedId(id);
        if (feedbackTimer.current !== null) {
          window.clearTimeout(feedbackTimer.current);
        }
        feedbackTimer.current = window.setTimeout(
          () => setCopiedId(null),
          COPY_FEEDBACK_MS,
        );
      })
      .catch(() => undefined);
  };

  const handleTogglePin = (id: string) => {
    toggleClipboardEntryPin(id)
      .then(() => useClipboardStore.getState().togglePin(id))
      .catch(() => undefined);
  };

  const handleDelete = (id: string) => {
    deleteClipboardEntry(id)
      .then(() => useClipboardStore.getState().deleteEntry(id))
      .catch(() => undefined);
  };

  const renderText = () => (
    <>
      <SearchInput
        value={query}
        onChange={setQuery}
        placeholder="Search clips"
      />
      {entries.length === 0 ? (
        <EmptyState
          icon={ClipboardList}
          title="No clips yet"
          hint="Copy text and it will land here, ready to paste again."
        />
      ) : visibleEntries.length === 0 ? (
        <EmptyState
          icon={ClipboardList}
          title="No matches"
          hint="Try a different word or clear the search."
        />
      ) : (
        <div className="min-h-0 flex-1 space-y-2 overflow-y-auto pr-0.5">
          {visibleEntries.map((entry) => (
            <article
              key={entry.id}
              className="group rounded-control border border-hairline bg-elevated/60 p-3 transition-colors duration-150 ease-out-quart hover:border-hairline-strong"
            >
              <p className="line-clamp-4 whitespace-pre-wrap break-words text-xs leading-relaxed text-ink-secondary">
                {entry.content}
              </p>
              <footer className="mt-2 flex items-center justify-between">
                <div className="flex items-center gap-1.5">
                  {entry.pinned && (
                    <Pin
                      size={11}
                      strokeWidth={1.75}
                      className="fill-current text-amber-400/90"
                    />
                  )}
                  <time
                    dateTime={entry.capturedAt}
                    className="text-[10px] tabular-nums text-ink-muted"
                  >
                    {formatTimestamp(entry.capturedAt)}
                  </time>
                </div>
                <div
                  className={`flex items-center gap-0.5 transition-opacity duration-150 ease-out-quart ${
                    copiedId === entry.id
                      ? "opacity-100"
                      : "opacity-0 group-hover:opacity-100 group-focus-within:opacity-100"
                  }`}
                >
                  <IconButton
                    label="Copy clip"
                    size="sm"
                    onClick={() => handleCopy(entry.id)}
                  >
                    {copiedId === entry.id ? (
                      <Check size={13} strokeWidth={2} />
                    ) : (
                      <Copy size={13} strokeWidth={1.75} />
                    )}
                  </IconButton>
                  <IconButton
                    label={entry.pinned ? "Unpin clip" : "Pin clip"}
                    size="sm"
                    onClick={() => handleTogglePin(entry.id)}
                  >
                    {entry.pinned ? (
                      <PinOff size={13} strokeWidth={1.75} />
                    ) : (
                      <Pin size={13} strokeWidth={1.75} />
                    )}
                  </IconButton>
                  <IconButton
                    label="Delete clip"
                    size="sm"
                    onClick={() => handleDelete(entry.id)}
                  >
                    <Trash2 size={13} strokeWidth={1.75} />
                  </IconButton>
                </div>
              </footer>
            </article>
          ))}
        </div>
      )}
    </>
  );

  return (
    <div className="flex h-full min-h-0 flex-col gap-3">
      <header className="flex items-center justify-between">
        <h2 className="text-[13px] font-semibold">ClipStack</h2>
        <div role="group" aria-label="Clipboard category" className="flex gap-0.5 rounded-full bg-elevated p-0.5">
          {(["text", "images"] as const).map((value) => (
            <button
              type="button"
              key={value}
              aria-pressed={value === category}
              onClick={() => setCategory(value)}
              className="cursor-pointer rounded-full px-3 py-1 text-[11px] font-medium text-ink-muted outline-none hover:text-ink-secondary focus-visible:ring-1 focus-visible:ring-hairline-strong aria-pressed:bg-raised aria-pressed:text-ink"
            >
              {value === "text" ? "Text" : "Images"}
            </button>
          ))}
        </div>
      </header>
      {category === "images" ? <ImageHistory /> : renderText()}
    </div>
  );
}

function formatTimestamp(capturedAt: string): string {
  const date = new Date(capturedAt);
  const sameDay = date.toDateString() === new Date().toDateString();
  return sameDay
    ? date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
    : date.toLocaleString([], {
        month: "short",
        day: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      });
}
