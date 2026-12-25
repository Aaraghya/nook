import { Keyboard, Pause, Play } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { Button } from "./Button";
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
        className={`focus-lamp flex h-7 cursor-pointer items-center gap-1 rounded-full px-2 text-xs font-medium disabled:opacity-40 ${paused ? "bg-lamp/14 text-lamp hover:bg-lamp/20" : "text-ink-secondary hover:bg-raised hover:text-ink"}`}
        onClick={() => {
          setError("");
          void invoke("toggle_capture").catch(e => setError(String(e)));
        }}>
        {paused ? <Play size={13} /> : <Pause size={13} />}
        <span aria-live="polite">{paused ? "Paused" : "Pause"}</span>
      </button>
      <IconButton size="sm" label={"Clipboard capture shortcut: " + shortcut}
        className={warning ? "text-danger" : ""} onClick={configure}>
        <Keyboard size={15} />
      </IconButton>
      {warning && !dialog.current?.open && (
        <button type="button" onClick={configure}
          className="focus-lamp absolute top-11 right-3 z-20 cursor-pointer rounded-control bg-raised px-3 py-2 text-[13px] text-danger shadow-panel">
          {warning}
        </button>
      )}
      <dialog ref={dialog} aria-label="Clipboard capture shortcut"
        className="m-auto w-72 rounded-card border border-hairline-strong bg-surface p-4 text-[13px] leading-snug text-ink shadow-panel backdrop:bg-[#120c18]/80"
        onClose={() => setError("")}>
        <form className="space-y-3" onSubmit={async event => {
          event.preventDefault();
          try {
            await invoke("set_capture_shortcut", { key: mods ? mods + "+" + letter : "" });
            dialog.current?.close();
          } catch (e) { setError(String(e)); }
        }}>
          <h2 className="font-display text-lg leading-tight font-semibold">Clipboard capture shortcut</h2>
          <p className="text-ink-secondary">Pause or resume from any app while Nook is running.</p>
          <div className="flex gap-2">
            <select aria-label="Modifiers" className="focus-lamp h-9 flex-1 cursor-pointer rounded-control border-r-8 border-transparent bg-raised px-3" value={mods}
              onChange={e => setMods(e.target.value)}>
              <option value="">Off</option>
              {["Ctrl+Shift", "Ctrl+Alt", "Alt+Shift"].map(m => <option key={m}>{m}</option>)}
            </select>
            <select aria-label="Letter" className="focus-lamp h-9 cursor-pointer rounded-control border-r-8 border-transparent bg-raised px-3 disabled:opacity-40" disabled={!mods}
              value={letter} onChange={e => setLetter(e.target.value)}>
              {Array.from("ABCDEFGHIJKLMNOPQRSTUVWXYZ", l =>
                <option key={l} disabled={mods === "Ctrl+Shift" && l === "N"}>{l}</option>)}
            </select>
          </div>
          {warning && <p role="alert" className="text-danger">{warning}</p>}
          <div className="flex justify-end gap-1">
            <Button variant="ghost" onClick={() => dialog.current?.close()}>Cancel</Button>
            <Button type="submit">Save</Button>
          </div>
        </form>
      </dialog>
    </>
  );
}
