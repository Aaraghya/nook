import type { ButtonHTMLAttributes } from "react";

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  /** primary: lamplit, one per view; ghost: text-only. */
  variant?: "primary" | "ghost";
}

const VARIANTS = {
  primary:
    "bg-lamp px-3.5 font-semibold text-soot hover:bg-glow active:bg-ember",
  ghost:
    "px-3 font-medium text-ink-secondary hover:bg-raised hover:text-ink",
} as const;

/** Text button; keep labels short. */
export function Button({
  variant = "primary",
  className = "",
  type,
  ...rest
}: ButtonProps) {
  return (
    <button
      type={type ?? "button"}
      className={`focus-lamp inline-flex h-8 cursor-pointer items-center justify-center gap-1.5 rounded-control text-[13px] transition-[scale] active:scale-95 duration-150 ease-out-quart disabled:pointer-events-none disabled:opacity-45 ${VARIANTS[variant]} ${className}`}
      {...rest}
    />
  );
}
