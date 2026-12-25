import { motion } from "framer-motion";
import { SPRING } from "./Motion";
import { useUiStore } from "../../stores/ui";
import type { TabId } from "../../types";

const TABS: readonly { id: TabId; label: string }[] = [
  { id: "clipboard", label: "Clipboard" },
  { id: "calendar", label: "Calendar" },
];

/** Section headings that double as tabs; the orb rolls under the open one. */
export function SegmentedTabs() {
  const activeTab = useUiStore((s) => s.activeTab);
  const setActiveTab = useUiStore((s) => s.setActiveTab);

  return (
    <nav aria-label="Sections">
      <div role="tablist" className="flex gap-5">
        {TABS.map((tab) => {
          const active = tab.id === activeTab;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setActiveTab(tab.id)}
              className={`focus-lamp relative cursor-pointer rounded-sm pb-2.5 font-display text-xl leading-tight font-semibold ${
                active ? "text-ink" : "text-ink-muted hover:text-ink-secondary"
              }`}
            >
              {tab.label}
              {active && (
                <motion.span
                  layoutId="active-orb"
                  layoutDependency={activeTab}
                  className="absolute bottom-0 left-1/2 -ml-[3px] size-1.5 rounded-full bg-lamp"
                  transition={SPRING}
                />
              )}
            </button>
          );
        })}
      </div>
    </nav>
  );
}
