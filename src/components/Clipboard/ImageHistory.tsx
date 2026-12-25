import { Check, Copy, Pin, PinOff, ScanText, Trash2, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { imageClips, pasteToPreviousApp, type ImageClip } from "../../services/clipboard";
import { filterImages, useImageStore } from "../../stores/clipboardImages";
import { useListKeys } from "../../hooks/useListKeys";
import { Button } from "../common/Button";
import { EmptyState } from "../common/EmptyState";
import { IconButton } from "../common/IconButton";
import { ClipList, ClipRow, Expand, Pop } from "../common/Motion";

function label(clip: ImageClip) {
  return clip.source || "Clipboard image";
}

function ImagePreview({ clip, close }: { clip: ImageClip; close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [url, setUrl] = useState<string>();
  const [failed, setFailed] = useState(false);
  const [reading, setReading] = useState<"idle" | "busy" | "done">("idle");
  const [readError, setReadError] = useState<string | null>(null);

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

  // The dialog animates shut in CSS (see globals.css), so unmount after that.
  const shut = () => dialog.current?.close();
  const handleClose = () => {
    if (!dialog.current?.open) window.setTimeout(close, 200);
  };

  const copyText = async () => {
    setReading("busy");
    setReadError(null);
    try {
      await imageClips.copyText(clip.id);
      setReading("done");
    } catch (reason) {
      setReadError(String(reason));
      setReading("idle");
    }
  };

  return (
    <dialog
      ref={dialog}
      aria-label="Image preview"
      onClose={handleClose}
      onClick={(event) => {
        if (event.target === event.currentTarget) shut();
      }}
      className="m-auto w-[calc(100%-1.5rem)] max-w-none rounded-card border border-hairline-strong bg-surface text-ink shadow-panel backdrop:bg-[#120c18]/80"
    >
      <header className="flex items-center justify-between gap-2 px-3 py-2">
        <div className="min-w-0">
          <h3 className="truncate font-display text-base font-medium">{label(clip)}</h3>
          <p className="text-xs text-ink-secondary">{clip.width} × {clip.height}</p>
        </div>
        <IconButton label="Close preview" onClick={shut}><X size={16} /></IconButton>
      </header>
      <Expand>
        {url && !failed ? (
          <img
            className="mx-auto max-h-[calc(100dvh-10rem)] w-full bg-elevated object-contain"
            src={url}
            alt={label(clip)}
            onError={() => setFailed(true)}
          />
        ) : (
          <p role="status" className="p-5 text-center text-[13px] text-ink-secondary">
            {failed ? "Couldn’t open this image." : "Loading preview…"}
          </p>
        )}
        <div className="flex items-center justify-end gap-2 p-2.5">
          {readError && (
            <p role="alert" className="min-w-0 flex-1 text-[13px] leading-snug text-danger">{readError}</p>
          )}
          <Button className="shrink-0" disabled={reading === "busy"} onClick={() => void copyText()}>
            <Pop id={reading === "done" ? "done" : "scan"}>
              {reading === "done" ? <Check size={15} strokeWidth={2.5} /> : <ScanText size={15} />}
            </Pop>
            {reading === "busy" ? "Reading…" : reading === "done" ? "Text copied" : "Copy text in image"}
          </Button>
        </div>
      </Expand>
    </dialog>
  );
}

export function ImageHistory({ query }: { query: string }) {
  const { entries, refresh, release, change, copy, copying, error } = useImageStore();
  const visibleEntries = filterImages(entries, query);
  const [previewId, setPreviewId] = useState<number>();
  const [copied, setCopied] = useState<number>();
  const selected = entries.find((clip) => clip.id === previewId);

  const highlighted = useListKeys(
    visibleEntries.map((clip) => clip.id),
    async (id) => { if (await copy(id)) await pasteToPreviousApp(); },
  );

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
      {error && <p role="alert" className="text-[13px] text-danger">{error}</p>}
      <ClipList
        empty={
          entries.length === 0 ? (
            <EmptyState
              key="empty"
              title="No images yet"
              hint="Copy an image or take a screenshot to see it here."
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
          {visibleEntries.map((clip, index) => {
            const date = new Date(clip.capturedAtMs);
            return (
              <ClipRow
                key={clip.id}
                pinned={clip.pinned}
                index={index}
                selected={clip.id === highlighted}
                className="flex items-center gap-1 p-2"
              >
                <button
                  type="button"
                  aria-label={`Preview ${label(clip)}, ${clip.width} × ${clip.height}`}
                  onClick={() => setPreviewId(clip.id)}
                  className="focus-lamp flex min-w-0 flex-1 cursor-pointer items-center gap-3 rounded-md text-left"
                >
                  <img className="h-14 w-[72px] shrink-0 rounded-md bg-surface object-contain" src={clip.thumbnail} alt="" />
                  <span className="min-w-0">
                    <span className="line-clamp-2 text-sm leading-tight font-medium">{label(clip)}</span>
                    <time
                      className="mt-0.5 block truncate text-xs tabular-nums text-ink-secondary"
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
                    size="sm" className="hover:bg-ink/10"
                    disabled={copying}
                    onClick={async () => { if (await copy(clip.id)) setCopied(clip.id); }}
                  >
                    <Pop id={copied === clip.id ? "copied" : "copy"}>
                      {copied === clip.id ? <Check size={15} className="text-success" /> : <Copy size={15} />}
                    </Pop>
                  </IconButton>
                  <IconButton label={clip.pinned ? "Unpin image" : "Pin image"} size="sm" className="hover:bg-ink/10" onClick={() => void change("pin", clip.id)}>
                    <Pop id={clip.pinned ? "unpin" : "pin"}>
                      {clip.pinned ? <PinOff size={15} className="text-lamp" /> : <Pin size={15} />}
                    </Pop>
                  </IconButton>
                  <IconButton label="Delete image" size="sm" className="hover:bg-ink/10" onClick={() => void change("remove", clip.id)}>
                    <Trash2 size={15} />
                  </IconButton>
                </div>
              </ClipRow>
            );
          })}
      </ClipList>
      {selected && <ImagePreview key={selected.id} clip={selected} close={() => setPreviewId(undefined)} />}
    </>
  );
}
