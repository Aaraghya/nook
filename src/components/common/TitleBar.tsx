import { getCurrentWindow } from "@tauri-apps/api/window";
import { Eye, EyeOff, Minus, Settings, X } from "lucide-react";
import { useCapture } from "../../stores/capture";
import { useUiStore } from "../../stores/ui";
import { IconButton } from "./IconButton";
import { Pop } from "./Motion";
import { NookMark } from "./NookMark";
import { UpdateButton } from "./UpdateNotice";

const appWindow = getCurrentWindow();

/**
 * Custom frameless title bar. Doubles as the window drag region; the close
 * button closes the app for now — minimise-to-tray replaces it in
 * Milestone 2 when the tray icon lands.
 */
export function TitleBar() {
  const capture = useCapture((s) => s.status);
  const toggleCapture = useCapture((s) => s.toggle);
  const paused = capture?.paused ?? false;
  const settingsOpen = useUiStore((s) => s.settingsOpen);
  const setSettingsOpen = useUiStore((s) => s.setSettingsOpen);

  return (
    <header
      data-tauri-drag-region
      className="flex h-11 shrink-0 items-center justify-between pl-4"
    >
      <div data-tauri-drag-region className="flex items-center gap-2">
        <NookMark lit className="pointer-events-none w-[18px]" />
        <span
          data-tauri-drag-region
          className="font-display text-lg leading-none font-semibold"
        >
          nook
        </span>
      </div>

      <div className="flex items-center gap-1 pr-2">
        <IconButton
          label={paused ? "Resume clipboard capture" : "Pause clipboard capture"}
          size="sm"
          disabled={!capture}
          className={paused ? "text-lamp" : ""}
          onClick={() => void toggleCapture()}
        >
          <Pop id={paused ? "on" : "off"}>
            {paused ? <EyeOff size={15} /> : <Eye size={15} />}
          </Pop>
        </IconButton>
        <UpdateButton />
        <IconButton
          label="Settings"
          size="sm"
          aria-expanded={settingsOpen}
          onClick={() => setSettingsOpen(!settingsOpen)}
        >
          <Settings size={15} />
        </IconButton>
        <IconButton
          label="Minimize"
          size="sm"
          onClick={() => void appWindow.close()}
        >
          <Minus size={16} strokeWidth={1.75} />
        </IconButton>
        <IconButton
          label="Close"
          size="sm"
          className="hover:bg-danger/15 hover:text-danger"
          onClick={() => void appWindow.close()}
        >
          <X size={16} strokeWidth={1.75} />
        </IconButton>
      </div>
    </header>
  );
}
