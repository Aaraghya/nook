import { useEffect, useState } from "react";
import { useUiStore } from "../stores/ui";

type Id = string | number;

/**
 * Arrow keys move through a clip list while the search box keeps focus, and
 * Enter picks the highlighted row. Returns the highlighted row's id.
 */
export function useListKeys<T extends Id>(ids: readonly T[], onEnter: (id: T) => void) {
  const [picked, setPicked] = useState<T>();
  const windowOpen = useUiStore((s) => s.windowOpen);
  const settingsOpen = useUiStore((s) => s.settingsOpen);
  // Falls back to the top row when a search or delete removes the picked one.
  const index = Math.max(0, picked === undefined ? 0 : ids.indexOf(picked));
  const selected = ids[index];

  useEffect(() => {
    if (windowOpen) setPicked(undefined);
  }, [windowOpen]);

  useEffect(() => {
    if (settingsOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement;
      const search = document.querySelector<HTMLInputElement>("[data-list-search]");
      const typing = target.matches("input, textarea, select") && target !== search;
      if (event.isComposing || typing || document.querySelector("dialog[open]")) return;
      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        event.preventDefault();
        const step = event.key === "ArrowDown" ? 1 : -1;
        setPicked(ids[Math.min(ids.length - 1, Math.max(0, index + step))]);
        search?.focus();
      } else if (
        event.key === "Enter" &&
        !event.repeat &&
        selected !== undefined &&
        (target === search || target === document.body)
      ) {
        event.preventDefault();
        onEnter(selected);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  });

  return selected;
}
