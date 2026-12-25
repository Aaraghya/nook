import { AnimatePresence, motion } from "framer-motion";
import { listen } from "@tauri-apps/api/event";
import { useEffect, type ComponentType } from "react";
import { CalendarPanel } from "./components/Calendar/CalendarPanel";
import { ClipboardPanel } from "./components/Clipboard/ClipboardPanel";
import { MusicCard } from "./components/MusicPlayer/MusicCard";
import { ClearAllButton } from "./components/common/ClearAllButton";
import { Expand, SlidePanel, SPRING } from "./components/common/Motion";
import { SegmentedTabs } from "./components/common/SegmentedTabs";
import { TitleBar } from "./components/common/TitleBar";
import { UpdateNotice } from "./components/common/UpdateNotice";
import { SettingsPanel } from "./components/Settings/SettingsPanel";
import { useCapture } from "./stores/capture";
import { useSettings } from "./stores/settings";
import { useUiStore } from "./stores/ui";
import type { TabId } from "./types";

const TAB_PANELS: Record<TabId, ComponentType> = {
  clipboard: ClipboardPanel,
  calendar: CalendarPanel,
};

/**
 * Compact floating panel: fixed header + persistent player, then the
 * active section below. Only the section content swaps on tab change.
 */
export default function App() {
  const activeTab = useUiStore((s) => s.activeTab);
  const ActivePanel = TAB_PANELS[activeTab];

  const windowOpen = useUiStore((s) => s.windowOpen);
  const setWindowOpen = useUiStore((s) => s.setWindowOpen);

  const settingsOpen = useUiStore((s) => s.settingsOpen);
  const paused = useCapture((s) => s.status?.paused ?? false);
  const captureError = useCapture((s) => s.error);
  const watchCapture = useCapture((s) => s.subscribe);
  const loadSettings = useSettings((s) => s.load);

  useEffect(() => void loadSettings(), [loadSettings]);
  useEffect(() => watchCapture(), [watchCapture]);

  useEffect(() => {
    // The first paint is an opening too; after that the Rust side says when.
    setWindowOpen(true);
    const subscription = listen<boolean>("window:open", (event) => setWindowOpen(event.payload));
    return () => void subscription.then((unlisten) => unlisten());
  }, [setWindowOpen]);

  return (
    <motion.div
      className="flex h-full flex-col overflow-clip"
      initial={false}
      animate={windowOpen ? { y: 0 } : { y: "100%" }}
      // The closing time must stay under CLOSE_MS in src-tauri/src/system/mod.rs.
      transition={windowOpen ? SPRING : { duration: 0.15, ease: "easeIn" }}
    >
      <TitleBar />
      <div className="relative flex min-h-0 flex-1 flex-col">
        <UpdateNotice />
        <main
          inert={settingsOpen}
          className="flex min-h-0 flex-1 flex-col gap-3 px-4 pb-4"
        >
          <MusicCard />
          <AnimatePresence initial={false}>
            {(paused || captureError) && (
              <Expand>
                <p role="status" className="rounded-control bg-lamp/14 px-3 py-2 text-[13px]">
                  {captureError ?? "Clipboard capture is paused. Nothing you copy is saved."}
                </p>
              </Expand>
            )}
          </AnimatePresence>
          <div className="flex shrink-0 items-center justify-between gap-2">
            <SegmentedTabs />
            <ClearAllButton />
          </div>
          <div className="min-h-0 flex-1 overflow-x-clip">
            <AnimatePresence mode="wait" initial={false}>
              <SlidePanel
                key={activeTab}
                className="h-full"
                from={activeTab === "clipboard" ? "left" : "right"}
              >
                <ActivePanel />
              </SlidePanel>
            </AnimatePresence>
          </div>
        </main>
        <AnimatePresence>{settingsOpen && <SettingsPanel />}</AnimatePresence>
      </div>
    </motion.div>
  );
}
