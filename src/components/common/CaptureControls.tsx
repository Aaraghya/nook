import { Keyboard, Pause, Play } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { IconButton } from "./IconButton";

interface Status {
  paused: boolean;
  shortcut: string;
  available: boolean;
  revision: number;
}

export function CaptureControls() {
  const [status, setStatus] = useState<Status>();
  const [error, setError] = useState("");
  const dialog = useRef<HTMLDialogElement>(null);
  const [mods, setMods] = useState("");
  const [letter, setLetter] = useState("P");

  useEffect(() => {
    let active = true;
    function receive(next: Status) {
      if (active && next) setStatus(old => !old || old.revision <= next.revision ? next : old);
    }
    const changed = listen<Status>("capture:changed", e => receive(e.payload));
    const failed = listen<string>("capture:error", e => setError(e.payload));
    changed.then(() => invoke<Status>("capture_status")).then(receive)
      .catch(() => setError("Couldn’t read clipboard capture status."));
    return () => {
      active = false;
      void changed.then(stop => stop());
      void failed.then(stop => stop());
    };
  }, []);

  const paused = status?.paused;
  const shortcut = status?.shortcut || "Off";
  const warning = error || (status && !status.available ? "Shortcut unavailable. Choose another." : "");
  const action = paused ? "Resume clipboard capture" : "Pause clipboard capture";

  function configure() {
    const key = status?.shortcut || "";
    setMods(key.slice(0, -2));
    setLetter(key.slice(-1) || "P");
    setError("");
    dialog.current?.showModal();
  }

  return (
    <>
      <button type="button" disabled={!status} aria-label={action}
        title={action + (status?.available && status.shortcut ? " (" + shortcut + ")" : "")}
        className={`flex h-7 cursor-pointer items-center gap-1 rounded-full px-2 text-xs hover:bg-raised focus-visible:outline disabled:opacity-40 ${paused ? "bg-elevated text-amber-400" : "text-ink-secondary"}`}
        onClick={() => {
          setError("");
          void invoke("toggle_capture").catch(e => setError(String(e)));
        }}>
        {paused ? <Play size={13} /> : <Pause size={13} />}
        <span aria-live="polite">{paused ? "Paused · Resume" : "Pause"}</span>
      </button>
      <IconButton size="sm" label={"Clipboard capture shortcut: " + shortcut}
        className={warning ? "text-amber-400" : ""} onClick={configure}>
        <Keyboard size={15} />
      </IconButton>
      {warning && !dialog.current?.open && (
        <button type="button" onClick={configure}
          className="absolute top-11 right-3 z-20 rounded-control bg-raised p-2 text-xs text-amber-400">
          {warning}
        </button>
      )}
      <dialog ref={dialog} aria-label="Clipboard capture shortcut"
        className="m-auto w-72 rounded-card border border-hairline bg-surface p-4 text-xs text-ink backdrop:bg-black/60"
        onClose={() => setError("")}>
        <form className="space-y-3" onSubmit={async event => {
          event.preventDefault();
          try {
            await invoke("set_capture_shortcut", { key: mods ? mods + "+" + letter : "" });
            dialog.current?.close();
          } catch (e) { setError(String(e)); }
        }}>
          <h2 className="text-sm font-semibold">Clipboard capture shortcut</h2>
          <p>Pause or resume from any app while Nook is running.</p>
          <div className="flex gap-2">
            <select aria-label="Modifiers" className="flex-1 rounded-control bg-raised p-2" value={mods}
              onChange={e => setMods(e.target.value)}>
              <option value="">Off</option>
              {["Ctrl+Shift", "Ctrl+Alt", "Alt+Shift"].map(m => <option key={m}>{m}</option>)}
            </select>
            <select aria-label="Letter" className="rounded-control bg-raised p-2" disabled={!mods}
              value={letter} onChange={e => setLetter(e.target.value)}>
              {Array.from("ABCDEFGHIJKLMNOPQRSTUVWXYZ", l =>
                <option key={l} disabled={mods === "Ctrl+Shift" && l === "N"}>{l}</option>)}
            </select>
          </div>
          {warning && <p role="alert" className="text-amber-400">{warning}</p>}
          <div className="flex justify-end gap-3">
            <button type="button" onClick={() => dialog.current?.close()}>Cancel</button>
            <button className="rounded-control bg-raised px-3 py-2">Save</button>
          </div>
        </form>
      </dialog>
    </>
  );
}
