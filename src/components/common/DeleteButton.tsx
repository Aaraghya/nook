import { Trash2 } from "lucide-react";
import type { MouseEventHandler } from "react";
import { Pop } from "./Motion";

/** Delete that asks for a second click. The caller owns the armed state. */
export function DeleteButton({
  label,
  armed,
  onClick,
}: {
  label: string;
  armed: boolean;
  onClick: MouseEventHandler<HTMLButtonElement>;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={armed ? `Confirm delete ${label}` : `Delete ${label}`}
      title={armed ? "Click again to delete" : `Delete ${label}`}
      className={`focus-lamp inline-flex h-7 min-w-7 shrink-0 cursor-pointer items-center justify-center rounded-full ${
        armed
          ? "bg-danger/15 px-2.5 text-danger"
          : "text-ink-muted hover:bg-ink/10 hover:text-ink"
      }`}
    >
      <Pop id={armed ? "armed" : "idle"}>
        {armed ? (
          <span className="text-xs font-semibold">Delete?</span>
        ) : (
          <Trash2 size={15} strokeWidth={1.75} />
        )}
      </Pop>
    </button>
  );
}
