import { Check, Copy, Image, Pin, PinOff, Trash2, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { imageClips, type ImageClip } from "../../services/clipboard";
import { SearchInput } from "../common/SearchInput";
import { filterImages, useImageStore } from "../../stores/clipboardImages";
import { EmptyState } from "../common/EmptyState";
import { IconButton } from "../common/IconButton";

function label(clip: ImageClip) {
  return clip.source || "Clipboard image";
}

function ImagePreview({ clip, close }: { clip: ImageClip; close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [url, setUrl] = useState<string>();
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const element = dialog.current!;
    element.showModal();
    let cancelled = false;
    let preview: string | undefined;
    imageClips.preview(clip.id).then((blob) => {
      if (cancelled) return;
      preview = URL.createObjectURL(blob);
      setUrl(preview);
    }).catch(() => {
      if (!cancelled) setFailed(true);
    });
    return () => {
      cancelled = true;
      if (preview) URL.revokeObjectURL(preview);
      element.close();
    };
  }, [clip.id]);

  return (
    <dialog
      ref={dialog}
      aria-label="Image preview"
      onCancel={close}
      onClick={(event) => {
        if (event.target === event.currentTarget) close();
      }}
      className="m-auto w-[calc(100%-1.5rem)] max-w-none rounded-card border border-hairline-strong bg-surface text-ink shadow-panel backdrop:bg-black/70"
    >
      <header className="flex items-center justify-between gap-2 px-3 py-2">
        <div className="min-w-0">
          <h3 className="truncate text-xs font-medium">{label(clip)}</h3>
          <p className="text-[11px] text-ink-secondary">{clip.width} × {clip.height}</p>
        </div>
        <IconButton label="Close preview" onClick={close}><X size={16} /></IconButton>
      </header>
      {url && !failed ? (
        <img
          className="mx-auto max-h-[calc(100dvh-6rem)] w-full bg-elevated object-contain"
          src={url}
          alt={label(clip)}
          onError={() => setFailed(true)}
        />
      ) : (
        <p role="status" className="p-5 text-center text-xs text-ink-secondary">
          {failed ? "Couldn’t open this image." : "Loading preview…"}
        </p>
      )}
    </dialog>
  );
}

export function ImageHistory() {
  const { entries, refresh, release, change, copy, copying, error } = useImageStore();
  const [query, setQuery] = useState("");
  const visibleEntries = filterImages(entries, query);
  const [previewId, setPreviewId] = useState<number>();
  const [copied, setCopied] = useState<number>();
  const selected = entries.find((clip) => clip.id === previewId);

  useEffect(() => {
    let active = true;
    let stop: (() => void) | undefined;
    imageClips.subscribe(() => { if (active) void refresh(); }).then((unlisten) => {
      if (!active) return unlisten();
      stop = unlisten;
      void refresh();
    }).catch(() => { if (active) void refresh(); });
    return () => {
      active = false;
      stop?.();
      release();
    };
  }, [refresh, release]);

  useEffect(() => {
    if (copied === undefined) return;
    const timer = window.setTimeout(() => setCopied(undefined), 1200);
    return () => window.clearTimeout(timer);
  }, [copied]);

  return (
    <>
      <SearchInput value={query} onChange={setQuery} placeholder="Search images" />
      {error && <p role="alert" className="text-xs text-danger">{error}</p>}
      {entries.length === 0 ? (
        <EmptyState
          icon={Image}
          title="No images yet"
          hint="Copy an image or take a screenshot to see it here."
        />
      ) : visibleEntries.length === 0 ? (
        <EmptyState icon={Image} title="No matches" hint="Try a different word or clear the search." />
      ) : (
        <div className="min-h-0 flex-1 space-y-2 overflow-y-auto pr-0.5">
          {visibleEntries.map((clip) => {
            const date = new Date(clip.capturedAtMs);
            return (
              <article
                key={clip.id}
                className="flex items-center gap-1 rounded-control border border-hairline bg-elevated/60 p-2 hover:border-hairline-strong"
              >
                <button
                  type="button"
                  aria-label={`Preview ${label(clip)}, ${clip.width} × ${clip.height}`}
                  onClick={() => setPreviewId(clip.id)}
                  className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 rounded-lg text-left outline-none focus-visible:ring-1 focus-visible:ring-hairline-strong"
                >
                  <img className="h-12 w-16 shrink-0 rounded-lg bg-surface object-contain" src={clip.thumbnail} alt="" />
                  <span className="min-w-0">
                    <span className="block truncate text-xs font-medium">{label(clip)}</span>
                    <time
                      className="mt-0.5 block truncate text-[10px] tabular-nums text-ink-secondary"
                      dateTime={date.toISOString()}
                      title={date.toLocaleString()}
                    >
                      {date.toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })}
                    </time>
                  </span>
                </button>
                <div className="flex shrink-0">
                  <IconButton
                    label={copied === clip.id ? "Image copied" : "Copy image"}
                    size="sm"
                    disabled={copying}
                    onClick={async () => { if (await copy(clip.id)) setCopied(clip.id); }}
                  >
                    {copied === clip.id ? <Check size={14} className="text-success" /> : <Copy size={14} />}
                  </IconButton>
                  <IconButton label={clip.pinned ? "Unpin image" : "Pin image"} size="sm" onClick={() => void change("pin", clip.id)}>
                    {clip.pinned ? <PinOff size={14} className="text-amber-400/90" /> : <Pin size={14} />}
                  </IconButton>
                  <IconButton label="Delete image" size="sm" onClick={() => void change("remove", clip.id)}>
                    <Trash2 size={14} />
                  </IconButton>
                </div>
              </article>
            );
          })}
        </div>
      )}
      {selected && <ImagePreview key={selected.id} clip={selected} close={() => setPreviewId(undefined)} />}
    </>
  );
}
