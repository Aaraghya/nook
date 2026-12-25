import { X } from "lucide-react";
import { motion } from "framer-motion";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { fetchClipboardEntries } from "../../services/clipboard";
import { shortcutFrom, type Settings } from "../../services/settings";
import { useClipboardStore } from "../../stores/clipboard";
import { useCapture } from "../../stores/capture";
import { useSettings } from "../../stores/settings";
import { useUiStore } from "../../stores/ui";
import { Button } from "../common/Button";
import { IconButton } from "../common/IconButton";
import { EASE, SPRING } from "../common/Motion";

const FIELD =
  "h-9 rounded-control bg-raised px-3 text-[13px] text-ink outline-none placeholder:text-ink-muted focus-visible:ring-2 focus-visible:ring-lamp";

// The see-through border keeps the arrow off the edge.
const SELECT = `${FIELD} shrink-0 cursor-pointer border-r-8 border-transparent`;

function Row({
  label,
  hint,
  htmlFor,
  stacked = false,
  children,
}: {
  label: string;
  hint?: ReactNode;
  htmlFor: string;
  stacked?: boolean;
  children: ReactNode;
}) {
  return (
    <div
      className={`rounded-control bg-elevated p-3 ${
        stacked ? "space-y-2" : "flex items-center justify-between gap-3"
      }`}
    >
      <div className="min-w-0">
        <label htmlFor={htmlFor} className="text-sm font-semibold">{label}</label>
        {hint && <p className="mt-0.5 text-[13px] leading-snug text-ink-secondary">{hint}</p>}
      </div>
      {children}
    </div>
  );
}

function Toggle({ id, on, onChange }: { id: string; on: boolean; onChange: (on: boolean) => void }) {
  return (
    <button
      id={id}
      type="button"
      role="switch"
      aria-checked={on}
      onClick={() => onChange(!on)}
      className={`focus-lamp flex h-6 w-10 shrink-0 cursor-pointer items-center rounded-full p-0.5 ${
        on ? "justify-end bg-lamp" : "justify-start bg-raised"
      }`}
    >
      <motion.span
        layout
        transition={SPRING}
        className={`size-5 rounded-full ${on ? "bg-soot" : "bg-ink-muted"}`}
      />
    </button>
  );
}

/** Click, then press the new keys. */
function ShortcutButton({
  id,
  value,
  optional = false,
  onChange,
}: {
  id: string;
  value: string;
  /** Backspace turns it off. */
  optional?: boolean;
  onChange: (value: string) => void;
}) {
  const [recording, setRecording] = useState(false);
  return (
    <Button
      id={id}
      variant="ghost"
      className="shrink-0 bg-raised"
      onClick={() => setRecording(true)}
      onBlur={() => setRecording(false)}
      onKeyDown={(event) => {
        if (!recording || event.key === "Tab") return;
        event.preventDefault();
        event.stopPropagation();
        if (event.key === "Escape") return setRecording(false);
        const next = optional && event.key === "Backspace" ? "" : shortcutFrom(event);
        if (next === null) return;
        setRecording(false);
        if (next !== value) onChange(next);
      }}
    >
      {recording ? "Press keys…" : value.replaceAll("+", " + ") || "Off"}
    </Button>
  );
}

/** Text that saves on Enter or when you leave the field. */
function SavedText({
  id,
  value,
  onSave,
  ...rest
}: {
  id: string;
  value: string;
  onSave: (value: string) => void;
  placeholder: string;
  type?: "text" | "password";
}) {
  const [text, setText] = useState(value);
  useEffect(() => setText(value), [value]);
  const save = () => { if (text !== value) onSave(text); };
  return (
    <input
      id={id}
      autoComplete="off"
      spellCheck={false}
      value={text}
      onChange={(event) => setText(event.target.value)}
      onBlur={save}
      onKeyDown={(event) => { if (event.key === "Enter") save(); }}
      className={`${FIELD} w-full`}
      {...rest}
    />
  );
}

export function SettingsPanel() {
  const { settings, shortcut, load, save, saveShortcut } = useSettings();
  const { status: capture, toggle: toggleCapture, setShortcut: setPauseShortcut } = useCapture();
  const close = useUiStore((s) => s.setSettingsOpen);
  const [error, setError] = useState<string | null>(null);
  const panel = useRef<HTMLElement>(null);
  const id = useId();

  useEffect(() => {
    panel.current?.focus();
    void load();
  }, [load]);

  const update = async (patch: Partial<Settings>) => {
    setError(await save(patch));
    if (patch.historyLimit !== undefined) {
      // A lower limit drops old clips straight away.
      await fetchClipboardEntries()
        .then(useClipboardStore.getState().applyEntries)
        .catch(() => undefined);
    }
  };

  return (
    <motion.section
      ref={panel}
      tabIndex={-1}
      aria-label="Settings"
      initial={{ y: "100%" }}
      animate={{ y: 0, transition: { duration: 0.28, ease: EASE } }}
      exit={{ y: "100%", transition: { duration: 0.16, ease: "easeIn" } }}
      onKeyDown={(event) => { if (event.key === "Escape") close(false); }}
      className="absolute inset-0 z-20 flex flex-col bg-surface outline-none"
    >
      <header className="flex shrink-0 items-center justify-between px-4 pb-2.5">
        <h2 className="font-display text-xl font-semibold">Settings</h2>
        <IconButton label="Close settings" className="-mr-2" onClick={() => close(false)}>
          <X size={17} />
        </IconButton>
      </header>
      {error && (
        <p role="alert" className="mx-4 mb-2.5 rounded-control bg-danger/15 p-3 text-[13px] leading-snug text-danger">
          {error}
        </p>
      )}
      {!settings ? (
        <p className="px-4 text-[13px] text-ink-secondary">Settings couldn’t be loaded. Reopen Nook to try again.</p>
      ) : (
        <div className="min-h-0 flex-1 space-y-1.5 overflow-y-auto px-4 pb-4">
          <Row htmlFor={`${id}key`} label="Open Nook with">
            <ShortcutButton id={`${id}key`} value={shortcut} onChange={(value) => void saveShortcut(value).then(setError)} />
          </Row>
          <Row htmlFor={`${id}paused`} label="Pause clipboard capture" hint="Stop saving what you copy">
            <Toggle id={`${id}paused`} on={capture?.paused ?? false} onChange={() => void toggleCapture()} />
          </Row>
          <Row
            htmlFor={`${id}pause`}
            label="Pause or resume with"
            hint={capture && !capture.available ? "Unavailable. Choose another." : "Backspace while choosing turns it off"}
          >
            <ShortcutButton id={`${id}pause`} value={capture?.shortcut ?? ""} optional onChange={(value) => void setPauseShortcut(value).then(setError)} />
          </Row>
          <Row htmlFor={`${id}limit`} label="Clips to keep" hint="Pinned clips always stay">
            <select
              id={`${id}limit`}
              value={settings.historyLimit}
              onChange={(event) => void update({ historyLimit: Number(event.target.value) })}
              className={SELECT}
            >
              {[...new Set([50, 100, 250, 500, settings.historyLimit])].sort((a, b) => a - b).map((n) => (
                <option key={n}>{n}</option>
              ))}
            </select>
          </Row>
          <Row stacked htmlFor={`${id}apps`} label="Never save copies from" hint="App names, separated by commas">
            <SavedText
              id={`${id}apps`}
              placeholder="KeePass, 1Password"
              value={settings.ignoredApps.join(", ")}
              onSave={(text) => void update({ ignoredApps: text.split(",") })}
            />
          </Row>
          <Row htmlFor={`${id}remind`} label="Event reminders" hint="For events you preview in Nook">
            <select
              id={`${id}remind`}
              value={settings.remindMinutes ?? "off"}
              onChange={(event) =>
                void update({ remindMinutes: event.target.value === "off" ? null : Number(event.target.value) })
              }
              className={SELECT}
            >
              <option value="off">Off</option>
              {[5, 10, 15, 30, 60].map((n) => (
                <option key={n} value={n}>{n} min before</option>
              ))}
            </select>
          </Row>
          <Row
            stacked
            htmlFor={`${id}calendar`}
            label="Show today’s Google Calendar"
            hint="In Google Calendar on the web, open your calendar’s settings and copy “Secret address in iCal format”. It stays on this PC."
          >
            <SavedText
              id={`${id}calendar`}
              type="password"
              placeholder="Paste the address"
              value={settings.calendarUrl ?? ""}
              onSave={(text) => void update({ calendarUrl: text })}
            />
          </Row>
          <Row htmlFor={`${id}colors`} label="Match the album cover" hint="Tint Nook to what’s playing">
            <Toggle id={`${id}colors`} on={settings.coverColors} onChange={(on) => void update({ coverColors: on })} />
          </Row>
        </div>
      )}
    </motion.section>
  );
}
