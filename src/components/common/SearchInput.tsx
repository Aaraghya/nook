import { Search, X } from "lucide-react";
import { useRef } from "react";

interface SearchInputProps {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
}

export function SearchInput({
  value,
  onChange,
  placeholder = "Search",
}: SearchInputProps) {
  const inputRef = useRef<HTMLInputElement>(null);

  return (
    <div className="flex h-9 shrink-0 items-center gap-2 rounded-control border border-transparent bg-elevated px-3 focus-within:border-lamp/60">
      <Search
        size={15}
        strokeWidth={1.75}
        className="shrink-0 text-ink-muted"
      />
      <input
        ref={inputRef}
        type="text"
        aria-label={placeholder}
        value={value}
        placeholder={placeholder}
        onChange={(event) => onChange(event.target.value)}
        className="min-w-0 flex-1 bg-transparent text-[13px] text-ink outline-none placeholder:text-ink-muted"
      />
      {value !== "" && (
        <button
          type="button"
          aria-label="Clear search"
          onClick={() => {
            onChange("");
            inputRef.current?.focus();
          }}
          className="focus-lamp inline-flex size-5 cursor-pointer items-center justify-center rounded-full text-ink-muted hover:bg-raised hover:text-ink"
        >
          <X size={13} strokeWidth={2} />
        </button>
      )}
    </div>
  );
}
