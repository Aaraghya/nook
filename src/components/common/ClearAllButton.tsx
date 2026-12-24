import { useCallback, useEffect, useRef, useState } from "react";
import { Trash2 } from "lucide-react";
import { clearClipboardEntries } from "../../services/clipboard";
import { useClipboardStore } from "../../stores/clipboard";
import { useImageStore } from "../../stores/clipboardImages";
import { useCalendarStore } from "../../stores/calendar";
import { useUiStore } from "../../stores/ui";

const ARM_MS = 3000;

export function ClearAllButton() {
  const [armed, setArmed] = useState(false);
  const [clearing, setClearing] = useState(false);
  const timer = useRef<number | null>(null);
  const clearClipboard = useClipboardStore((s) => s.clear);
  const clearCalendar = useCalendarStore((s) => s.clearEntries);
  const activeTab = useUiStore((s) => s.activeTab);
  const category = useClipboardStore((s) => s.category);
  const images = activeTab === "clipboard" && category === "images";
  const clearLabel = activeTab === "calendar" ? "Calendar" : images ? "Images" : "Text";

  useEffect(() => {
    return () => {
      if (timer.current !== null) window.clearTimeout(timer.current);
    };
  }, []);

  const disarm = useCallback(() => {
    setArmed(false);
    if (timer.current !== null) {
      window.clearTimeout(timer.current);
      timer.current = null;
    }
  }, []);

  useEffect(() => disarm(), [clearLabel, disarm]);

  const handleClick = useCallback(() => {
    if (!armed) {
      setArmed(true);
      if (timer.current !== null) window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => {
        setArmed(false);
        timer.current = null;
      }, ARM_MS);
      return;
    }
    disarm();
    setClearing(true);
    const clearActiveCategory = async () => {
      try {
        if (images) {
          await useImageStore.getState().clear();
        } else if (activeTab === "clipboard") {
          await clearClipboardEntries();
          clearClipboard();
        } else {
          clearCalendar();
        }
      } catch {
        return;
      } finally {
        setClearing(false);
      }
    };
    void clearActiveCategory();
  }, [
    activeTab,
    armed,
    clearCalendar,
    clearClipboard,
    disarm,
    images,
  ]);

  return (
    <button
      type="button"
      onClick={handleClick}
      disabled={clearing}
      aria-label={
        armed
          ? `Confirm clear all ${clearLabel} entries`
          : `Clear all ${clearLabel} entries`
      }
      title={`Clear all ${clearLabel} entries`}
      className={`flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-full border transition-colors duration-150 ease-out-quart focus-visible:ring-1 focus-visible:ring-hairline-strong ${
        armed
          ? "border-danger/40 bg-danger/15 text-danger"
          : "border-hairline bg-elevated text-ink-muted hover:text-ink-secondary"
      }`}
    >
      {armed ? (
        <span className="text-[10px] font-semibold">Sure?</span>
      ) : (
        <Trash2 size={14} strokeWidth={1.75} />
      )}
    </button>
  );
}
