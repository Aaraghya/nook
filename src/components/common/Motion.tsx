import { AnimatePresence, motion, useReducedMotion, type HTMLMotionProps } from "framer-motion";
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";

// Nook never fades: things slide, scale or grow, always fully opaque.
export const SPRING = { type: "spring", stiffness: 420, damping: 34 } as const;
export const EASE = [0.25, 1, 0.5, 1] as const;

/** Swaps small content (an icon, a short label) with a pop when `id` changes. */
export function Pop({ id, children }: { id: string; children: ReactNode }) {
  return (
    <motion.span
      key={id}
      className="inline-flex"
      initial={{ scale: 0 }}
      animate={{ scale: 1 }}
      transition={{ type: "spring", stiffness: 600, damping: 24 }}
    >
      {children}
    </motion.span>
  );
}

/** A box that opens, closes and follows its content's height. */
export function Expand({ children }: { children: ReactNode }) {
  const content = useRef<HTMLDivElement>(null);
  const [height, setHeight] = useState<number | "auto">("auto");
  const still = useReducedMotion();

  useLayoutEffect(() => {
    const element = content.current!;
    const observer = new ResizeObserver(() => setHeight(element.offsetHeight));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  return (
    <motion.div
      className="shrink-0 overflow-hidden"
      initial={{ height: 0 }}
      animate={{ height }}
      exit={{ height: 0 }}
      transition={{ duration: still ? 0 : 0.24, ease: EASE }}
    >
      <div ref={content} className="flow-root">{children}</div>
    </motion.div>
  );
}

/**
 * Section content that slides in from, and back out to, its tab's side.
 * The parent has to clip it.
 */
export function SlidePanel({ from, ...rest }: HTMLMotionProps<"div"> & { from: "left" | "right" }) {
  const x = from === "left" ? "-110%" : "110%";
  return (
    <motion.div
      initial={{ x }}
      animate={{ x: 0, transition: { duration: 0.22, ease: EASE } }}
      exit={{ x, transition: { duration: 0.12, ease: "easeIn" } }}
      {...rest}
    />
  );
}

/** Scrolling clip list. Rows glide to new positions; `empty` pops up over it. */
export function ClipList({ children, empty }: { children: ReactNode; empty: ReactNode }) {
  return (
    <div className="relative -mx-1 min-h-0 flex-1">
      <motion.div
        layoutScroll
        className="absolute inset-0 grid grid-cols-1 content-start gap-1.5 overflow-x-hidden overflow-y-auto px-1"
      >
        <AnimatePresence mode="popLayout">{children}</AnimatePresence>
      </motion.div>
      <AnimatePresence>{empty}</AnimatePresence>
    </div>
  );
}

export function ClipRow({
  pinned,
  index,
  selected,
  className = "",
  children,
  ...rest
}: Omit<HTMLMotionProps<"article">, "children"> & {
  pinned: boolean;
  index: number;
  /** Highlighted for the arrow keys. */
  selected: boolean;
  children: ReactNode;
}) {
  const marker = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (selected) marker.current?.parentElement?.scrollIntoView({ block: "nearest" });
  }, [selected]);

  return (
    <motion.article
      layout="position"
      // Only a move or a pin needs remeasuring, not every hover or copy.
      layoutDependency={`${index}${pinned}`}
      initial={{ x: "-110%" }}
      animate={{
        x: 0,
        transition: { ...SPRING, delay: Math.min(index, 8) * 0.025 },
      }}
      exit={{ x: "-110%", transition: { duration: 0.16, ease: "easeIn" } }}
      transition={SPRING}
      className={`relative rounded-control ${
        pinned ? "bg-lamp/14 hover:bg-lamp/20" : "bg-elevated hover:bg-raised"
      } ${className}`}
      aria-current={selected || undefined}
      {...rest}
    >
      {children}
      <span
        ref={marker}
        aria-hidden
        className={`pointer-events-none absolute inset-0 rounded-control ring-2 ring-lamp/70 ring-inset ${
          selected ? "" : "hidden"
        }`}
      />
    </motion.article>
  );
}
