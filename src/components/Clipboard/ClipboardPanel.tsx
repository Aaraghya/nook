import { Check, Copy, ExternalLink, Pin, PinOff, Trash2 } from "lucide-react";
import { AnimatePresence, motion } from "framer-motion";
import { useEffect, useMemo, useRef, useState } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { useListKeys } from "../../hooks/useListKeys";
import {
  copyClipboardEntry,
  deleteClipboardEntry,
  fetchClipboardEntries,
  openLink,
  pasteToPreviousApp,
  subscribeClipboardNew,
  toggleClipboardEntryPin,
} from "../../services/clipboard";
import { colorIn, linkIn } from "../../services/smartClip";
import { useUiStore } from "../../stores/ui";
import { sortClipboardEntries, useClipboardStore } from "../../stores/clipboard";
import { EmptyState } from "../common/EmptyState";
import { IconButton } from "../common/IconButton";
import { ClipList, ClipRow, Pop, SlidePanel, SPRING } from "../common/Motion";
import { SearchInput } from "../common/SearchInput";
import { ImageHistory } from "./ImageHistory";
import { SnippetList } from "./SnippetList";

const COPY_FEEDBACK_MS = 1200;

const CATEGORIES = [
  { id: "text", label: "Text", search: "Search clips" },
  { id: "images", label: "Images", search: "Search images" },
  { id: "snippets", label: "Snippets", search: "Search snippets" },
] as const;

function TextHistory({ query }: { query: string }) {
  const entries = useClipboardStore((s) => s.entries);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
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

  const selected = useListKeys(
    visibleEntries.map((entry) => entry.id),
    (id) => {
      copyClipboardEntry(id)
        .then(pasteToPreviousApp)
        .then(() => setError(null), (reason) => setError(String(reason)));
    },
  );

  return (
    <>
      {error && <p role="alert" className="text-[13px] text-danger">{error}</p>}
    <ClipList
      empty={
        entries.length === 0 ? (
          <EmptyState
            key="empty"
            title="No clips yet"
            hint="Copy text and it will land here, ready to paste again."
          />
        ) : visibleEntries.length === 0 ? (
          <EmptyState
            key="no-match"
            title="No matches"
            hint="Try a different word or clear the search."
          />
        ) : null
      }
    >
          {visibleEntries.map((entry, index) => (
            <ClipRow
              key={entry.id}
              pinned={entry.pinned}
              index={index}
              selected={entry.id === selected}
              className="group px-3 pt-2.5 pb-2"
            >
              <div className="flex items-start gap-2">
                {colorIn(entry.content) && (
                  <span
                    aria-hidden
                    className="size-5 shrink-0 rounded-md ring-1 ring-hairline-strong"
                    style={{ backgroundColor: colorIn(entry.content)! }}
                  />
                )}
                <p className="line-clamp-4 min-w-0 whitespace-pre-wrap break-words text-sm leading-snug text-ink">
                  {entry.content}
                </p>
              </div>
              <footer className="mt-1 flex h-6 items-center justify-between">
                <div className="flex items-center gap-1.5">
                  {entry.pinned && (
                    <Pin
                      size={12}
                      strokeWidth={1.75}
                      aria-label="Pinned"
                      className="fill-current text-lamp"
                    />
                  )}
                  <time
                    dateTime={entry.capturedAt}
                    className="text-xs tabular-nums text-ink-muted group-hover:text-ink-secondary"
                  >
                    {formatTimestamp(entry.capturedAt)}
                  </time>
                </div>
                <div
                  className={`-mr-1.5 flex items-center gap-0.5 origin-right transition-[scale] duration-150 ease-out-quart ${
                    copiedId === entry.id
                      ? ""
                      : "scale-0 group-focus-within:scale-100 group-hover:scale-100"
                  }`}
                >
                  {linkIn(entry.content) && (
                    <IconButton
                      label="Open link"
                      className="hover:bg-ink/10"
                      size="sm"
                      onClick={() => {
                        openLink(linkIn(entry.content)!).then(
                          () => setError(null),
                          (reason) => setError(String(reason)),
                        );
                      }}
                    >
                      <ExternalLink size={15} strokeWidth={1.75} />
                    </IconButton>
                  )}
                  <IconButton
                    label={copiedId === entry.id ? "Clip copied" : "Copy clip"}
                    className="hover:bg-ink/10"
                    size="sm"
                    onClick={() => handleCopy(entry.id)}
                  >
                    <Pop id={copiedId === entry.id ? "copied" : "copy"}>
                      {copiedId === entry.id ? (
                        <Check size={15} strokeWidth={2.5} className="text-success" />
                      ) : (
                        <Copy size={15} strokeWidth={1.75} />
                      )}
                    </Pop>
                  </IconButton>
                  <IconButton
                    label={entry.pinned ? "Unpin clip" : "Pin clip"}
                    className="hover:bg-ink/10"
                    size="sm"
                    onClick={() => handleTogglePin(entry.id)}
                  >
                    <Pop id={entry.pinned ? "unpin" : "pin"}>
                      {entry.pinned ? (
                        <PinOff size={15} strokeWidth={1.75} />
                      ) : (
                        <Pin size={15} strokeWidth={1.75} />
                      )}
                    </Pop>
                  </IconButton>
                  <IconButton
                    label="Delete clip"
                    className="hover:bg-ink/10"
                    size="sm"
                    onClick={() => handleDelete(entry.id)}
                  >
                    <Trash2 size={15} strokeWidth={1.75} />
                  </IconButton>
                </div>
              </footer>
            </ClipRow>
          ))}
    </ClipList>
    </>
  );
}

export function ClipboardPanel() {
  const category = useClipboardStore((s) => s.category);
  const setCategory = useClipboardStore((s) => s.setCategory);
  const windowOpen = useUiStore((s) => s.windowOpen);
  const settingsOpen = useUiStore((s) => s.settingsOpen);
  const [query, setQuery] = useState("");

  return (
    <div className="flex h-full min-h-0 flex-col gap-2">
      <div role="group" aria-label="Clipboard category" className="flex h-9 shrink-0 rounded-control bg-elevated p-1">
        {CATEGORIES.map(({ id, label }) => (
          <button
            type="button"
            key={id}
            aria-pressed={id === category}
            onClick={() => {
              setCategory(id);
              setQuery("");
              document.querySelector<HTMLInputElement>("[data-list-search]")?.focus();
            }}
            className="focus-lamp relative flex-1 cursor-pointer rounded-md text-[13px] font-medium text-ink-muted hover:text-ink aria-pressed:text-ink"
          >
            {id === category && (
              <motion.span
                layoutId="category-pill"
                layoutDependency={category}
                className="absolute inset-0 rounded-md bg-raised"
                transition={SPRING}
              />
            )}
            <span className="relative">{label}</span>
          </button>
        ))}
      </div>
      <SearchInput
        value={query}
        onChange={setQuery}
        placeholder={CATEGORIES.find(({ id }) => id === category)?.search}
        focus={windowOpen && !settingsOpen}
        onEscape={() => void getCurrentWindow().close()}
      />
      <AnimatePresence mode="wait" initial={false}>
        <SlidePanel
          key={category}
          className="flex min-h-0 flex-1 flex-col gap-2"
          from={category === "text" ? "left" : "right"}
        >
          {category === "text" && <TextHistory query={query} />}
          {category === "images" && <ImageHistory query={query} />}
          {category === "snippets" && <SnippetList query={query} />}
        </SlidePanel>
      </AnimatePresence>
      <p className="shrink-0 text-xs text-ink-muted">Enter pastes into the app you came from</p>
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
