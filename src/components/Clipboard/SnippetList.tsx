import { Check, Copy, Pencil, Plus } from "lucide-react";
import { AnimatePresence } from "framer-motion";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { useListKeys } from "../../hooks/useListKeys";
import { pasteToPreviousApp, snippets, type Snippet } from "../../services/clipboard";
import { Button } from "../common/Button";
import { DeleteButton } from "../common/DeleteButton";
import { EmptyState } from "../common/EmptyState";
import { IconButton } from "../common/IconButton";
import { ClipList, ClipRow, Expand, Pop } from "../common/Motion";

const FIELD =
  "w-full rounded-md bg-surface px-2.5 py-2 text-sm text-ink outline-none placeholder:text-ink-muted focus:ring-2 focus:ring-lamp/60";

type Draft = Omit<Snippet, "id"> & { id: number | null };

export function SnippetList({ query }: { query: string }) {
  const [entries, setEntries] = useState<Snippet[]>();
  const [draft, setDraft] = useState<Draft | null>(null);
  const [copied, setCopied] = useState<number>();
  const [armed, setArmed] = useState<number>();
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => setEntries(await snippets.list()), []);
  const attempt = async (action: () => Promise<unknown>) => {
    try {
      await action();
      setError(null);
      return true;
    } catch (reason) {
      setError(String(reason));
      return false;
    }
  };

  useEffect(() => {
    void refresh().catch(() => setError("Couldn’t load snippets."));
  }, [refresh]);

  useEffect(() => {
    if (copied === undefined) return;
    const timer = window.setTimeout(() => setCopied(undefined), 1200);
    return () => window.clearTimeout(timer);
  }, [copied]);

  useEffect(() => {
    if (armed === undefined) return;
    const timer = window.setTimeout(() => setArmed(undefined), 3000);
    return () => window.clearTimeout(timer);
  }, [armed]);

  const needle = query.trim().toLowerCase();
  const visible = (entries ?? []).filter(
    ({ name, content }) =>
      name.toLowerCase().includes(needle) || content.toLowerCase().includes(needle),
  );
  const selected = useListKeys(
    visible.map((entry) => entry.id),
    (id) => void attempt(async () => {
      await snippets.copy(id);
      await pasteToPreviousApp();
    }),
  );

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!draft) return;
    const saved = await attempt(async () => {
      await snippets.save(draft.id, draft.name, draft.content);
      await refresh();
    });
    if (saved) setDraft(null);
  };

  return (
    <>
      {error && <p role="alert" className="text-[13px] text-danger">{error}</p>}
      <div className="shrink-0">
        <AnimatePresence initial={false}>
          {draft ? (
            <Expand key="form">
              <form onSubmit={submit} className="flex flex-col gap-2 rounded-card bg-elevated p-3">
                <input
                  autoFocus
                  aria-label="Snippet name"
                  placeholder="Name, like “Home address”"
                  maxLength={80}
                  value={draft.name}
                  onChange={(event) => setDraft({ ...draft, name: event.target.value })}
                  className={FIELD}
                />
                <textarea
                  aria-label="Snippet text"
                  placeholder="Text to paste"
                  rows={3}
                  value={draft.content}
                  onChange={(event) => setDraft({ ...draft, content: event.target.value })}
                  className={`${FIELD} resize-none`}
                />
                <div className="flex justify-end gap-1">
                  <Button variant="ghost" onClick={() => { setDraft(null); setError(null); }}>
                    Cancel
                  </Button>
                  <Button type="submit" disabled={!draft.name.trim() || !draft.content.trim()}>
                    Save snippet
                  </Button>
                </div>
              </form>
            </Expand>
          ) : (
            <Expand key="add">
              <Button
                variant="ghost"
                className="w-full bg-elevated"
                onClick={() => setDraft({ id: null, name: "", content: "" })}
              >
                <Plus size={15} strokeWidth={2.25} className="text-lamp" />
                New snippet
              </Button>
            </Expand>
          )}
        </AnimatePresence>
      </div>
      <ClipList
        empty={
          entries === undefined ? null : entries.length === 0 ? (
            <EmptyState
              key="empty"
              title="No snippets yet"
              hint="Save text you use a lot, like your address, and paste it any time."
            />
          ) : visible.length === 0 ? (
            <EmptyState key="no-match" title="No matches" hint="Try a different word or clear the search." />
          ) : null
        }
      >
        {visible.map((entry, index) => (
          <ClipRow
            key={entry.id}
            pinned={false}
            index={index}
            selected={entry.id === selected}
            className="group flex items-center gap-2 py-2 pr-1.5 pl-3"
          >
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-semibold">{entry.name}</p>
              <p className="truncate text-[13px] text-ink-secondary">{entry.content}</p>
            </div>
            <div className="flex shrink-0">
              <IconButton
                label={copied === entry.id ? "Snippet copied" : "Copy snippet"}
                size="sm"
                className="hover:bg-ink/10"
                onClick={async () => {
                  if (await attempt(() => snippets.copy(entry.id))) setCopied(entry.id);
                }}
              >
                <Pop id={copied === entry.id ? "copied" : "copy"}>
                  {copied === entry.id ? (
                    <Check size={15} strokeWidth={2.5} className="text-success" />
                  ) : (
                    <Copy size={15} strokeWidth={1.75} />
                  )}
                </Pop>
              </IconButton>
              <IconButton
                label={`Edit ${entry.name}`}
                size="sm"
                className="hover:bg-ink/10"
                onClick={() => setDraft(entry)}
              >
                <Pencil size={15} strokeWidth={1.75} />
              </IconButton>
              <DeleteButton
                label={entry.name}
                armed={armed === entry.id}
                onClick={() => {
                  if (armed !== entry.id) return setArmed(entry.id);
                  setArmed(undefined);
                  void attempt(async () => {
                    await snippets.remove(entry.id);
                    await refresh();
                  });
                }}
              />
            </div>
          </ClipRow>
        ))}
      </ClipList>
    </>
  );
}
