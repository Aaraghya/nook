/** The app icon's arch and orb. Unlit in empty states, lit in the title bar. */
export function NookMark({ lit = false, className = "" }: { lit?: boolean; className?: string }) {
  return (
    <span
      aria-hidden
      className={`arch flex aspect-[11/12] items-end justify-center overflow-hidden ${
        lit ? "brand-colors lamplight" : "bg-raised"
      } ${className}`}
    >
      <span className={`mb-[8%] aspect-square w-[26%] rounded-full ${lit ? "bg-orb" : "bg-ink-muted"}`} />
    </span>
  );
}
