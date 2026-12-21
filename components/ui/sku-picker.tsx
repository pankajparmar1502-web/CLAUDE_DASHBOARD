"use client";
import { useState } from "react";
import { Search } from "lucide-react";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

export type PickerOption = { code: string; hint?: string };

const norm = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, "");

/** How much of the start two codes share, used to float likely matches up. */
function sharedStart(a: string, b: string): number {
  const x = norm(a), y = norm(b);
  let i = 0;
  while (i < x.length && i < y.length && x[i] === y[i]) i++;
  return i;
}

/**
 * A searchable list of Master SKUs. Typing filters; with nothing typed the
 * codes that start like `near` come first, which is almost always the one
 * being looked for when matching a dispatched SKU to its master.
 */
export function SkuPicker({ options, value, onPick, placeholder = "Search Master SKU", near, className, limit = 40, inline = false }: {
  options: PickerOption[];
  value: string;
  onPick: (code: string) => void;
  placeholder?: string;
  near?: string;
  className?: string;
  limit?: number;
  /**
   * Render the list in the normal flow instead of floating it.
   *
   * A floating list is clipped by any scrolling ancestor, and inside a wide
   * table that scrolls sideways it simply never appeared: the box took text
   * and offered nothing to choose.
   */
  inline?: boolean;
}) {
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);

  const q = query.trim().toLowerCase();
  const matches = (() => {
    if (q) {
      return options
        .filter((o) => o.code.toLowerCase().includes(q) || (o.hint ?? "").toLowerCase().includes(q))
        .slice(0, limit);
    }
    if (!near) return options.slice(0, limit);
    return [...options]
      .map((o) => ({ o, score: sharedStart(near, o.code) }))
      .sort((a, b) => b.score - a.score || a.o.code.localeCompare(b.o.code))
      .slice(0, limit)
      .map((x) => x.o);
  })();

  return (
    <div className={cn("relative", className)}>
      <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-400" />
      <Input
        value={open ? query : value}
        placeholder={placeholder}
        className="pl-9"
        onFocus={() => { setOpen(true); setQuery(""); }}
        // A click on the list lands after blur, so closing waits a moment.
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        onChange={(e) => { setQuery(e.target.value); setOpen(true); }}
        onKeyDown={(e) => {
          if (e.key === "Enter" && matches[0]) { e.preventDefault(); onPick(matches[0].code); setOpen(false); }
          if (e.key === "Escape") setOpen(false);
        }}
      />
      {open ? (
        <ul className={cn(
          "scrollbar-thin mt-1 max-h-72 w-full overflow-y-auto rounded-card border border-ink-200 bg-white py-1",
          inline ? "relative" : "absolute z-30 sm:min-w-64 shadow-pop",
        )}>
          {matches.map((o) => (
            <li key={o.code}>
              <button
                type="button"
                className={cn(
                  "flex w-full items-center justify-between gap-2 px-3 py-1.5 text-left text-[13px]",
                  o.code === value ? "bg-brand-50 text-ink-900" : "text-ink-700 hover:bg-ink-100",
                )}
                onMouseDown={(e) => { e.preventDefault(); onPick(o.code); setOpen(false); }}
              >
                <span className="sku truncate">{o.code}</span>
                {o.hint ? <span className="shrink-0 text-[11px] text-ink-400">{o.hint}</span> : null}
              </button>
            </li>
          ))}
          {!matches.length ? <li className="px-3 py-2 text-[13px] text-ink-500">No Master SKU matches that.</li> : null}
        </ul>
      ) : null}
    </div>
  );
}
