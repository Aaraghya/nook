import { motion } from "framer-motion";
import { SPRING } from "./Motion";
import { NookMark } from "./NookMark";

interface EmptyStateProps {
  title: string;
  hint?: string;
}

/** Centered placeholder shown when a module has no content yet. */
export function EmptyState({ title, hint }: EmptyStateProps) {
  return (
    <motion.div
      initial={{ scale: 0 }}
      animate={{ scale: 1, transition: { ...SPRING, delay: 0.08 } }}
      exit={{ scale: 0, transition: { duration: 0.1 } }}
      className="absolute inset-0 flex flex-col items-center justify-center px-6 text-center"
    >
      <NookMark className="mb-4 w-12" />
      <p className="font-display text-lg font-medium text-ink">{title}</p>
      {hint && (
        <p className="mt-1 max-w-[240px] text-[13px] leading-relaxed text-ink-muted">
          {hint}
        </p>
      )}
    </motion.div>
  );
}
