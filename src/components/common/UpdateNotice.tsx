import { useEffect } from "react";
import { CircleArrowDown, LoaderCircle, X } from "lucide-react";
import { busy, useUpdates } from "../../stores/updates";
import { Button } from "./Button";
import { IconButton } from "./IconButton";

export function UpdateButton() {
  const { check, status, open } = useUpdates();
  useEffect(() => {
    const timer = window.setTimeout(() => void check(true), 4000);
    return () => window.clearTimeout(timer);
  }, [check]);

  const available = status.phase === "available";
  const label = available ? "Show available update" : "Check for updates";
  return (
    <IconButton
      label={label}
      size="sm"
      aria-expanded={open}
      onClick={() => void check()}
      disabled={open && busy(status)}
      className={available ? "text-success" : ""}
    >
      {busy(status) ? (
        <LoaderCircle size={15} className="motion-safe:animate-spin" />
      ) : (
        <CircleArrowDown size={15} />
      )}
    </IconButton>
  );
}

export function UpdateNotice() {
  const { status, open, install, check, dismiss } = useUpdates();
  if (!open) return null;

  const percent = status.phase === "downloading" && status.total
    ? Math.min(100, Math.floor(status.received * 100 / status.total))
    : undefined;
  return (
    <section
      aria-label="Nook updates"
      className="mx-4 mb-3 shrink-0 rounded-control border border-hairline bg-elevated p-3 text-xs"
    >
      <div className="flex items-center gap-2">
        <div role="status" className="min-w-0 flex-1">
          {status.phase === "checking" && "Checking for updates…"}
          {status.phase === "current" && "Nook is up to date."}
          {status.phase === "available" && (
            <>
              <p className="font-medium">Nook {status.offer.version} is available</p>
              <p className="mt-1 text-ink-secondary">
                {status.offer.portable
                  ? "This installs Nook on this PC. To stay portable, download the new ZIP instead."
                  : "Nook will close and reopen after installation."}
              </p>
            </>
          )}
          {status.phase === "downloading" && (
            <>
              Downloading update… {percent === undefined
                ? `${(status.received / 1048576).toFixed(1)} MB` : `${percent}%`}
              <progress aria-label="Download progress" value={percent} max={100}
                className="mt-2 block h-1 w-full accent-success" />
            </>
          )}
          {status.phase === "verifying" && "Verifying update signature…"}
          {status.phase === "installing" && "Starting installer… Nook will restart."}
          {status.phase === "error" && <span className="text-danger">{status.message}</span>}
        </div>
        {status.phase === "current" && (
          <IconButton size="sm" label="Dismiss update status" onClick={dismiss}><X size={14} /></IconButton>
        )}
      </div>
      {(status.phase === "available" || status.phase === "error") && (
        <div className="mt-2 flex justify-end gap-1">
          <Button variant="ghost" onClick={dismiss}>Later</Button>
          {status.phase === "available" ? (
            <Button onClick={() => void install()}>Install &amp; restart</Button>
          ) : (
            <Button onClick={() => void check()}>Check again</Button>
          )}
        </div>
      )}
    </section>
  );
}
