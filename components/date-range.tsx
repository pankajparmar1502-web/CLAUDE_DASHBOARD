"use client";
import { useRouter } from "next/navigation";
import { useCallback } from "react";
import { cn } from "@/lib/utils";
import type { RangeKey } from "@/lib/ist";

const PRESETS: { key: RangeKey; label: string }[] = [
  { key: "today", label: "Today" },
  { key: "yesterday", label: "Yesterday" },
  { key: "last7", label: "Last 7 days" },
  { key: "month", label: "This month" },
  { key: "all", label: "Till date" },
];

/** Shared date filter. Writes range/from/to into the URL so pages stay linkable. */
export function DateRangePicker({ range, from, to, showDates = true }: {
  range: RangeKey; from: string; to: string; showDates?: boolean;
}) {
  const router = useRouter();

  const push = useCallback((next: Record<string, string>) => {
    const sp = new URLSearchParams(window.location.search);
    for (const [k, v] of Object.entries(next)) { if (v) sp.set(k, v); else sp.delete(k); }
    router.push(`${window.location.pathname}?${sp.toString()}`);
  }, [router]);

  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {PRESETS.map((p) => (
        <button
          key={p.key}
          onClick={() => push({ range: p.key, from: "", to: "" })}
          className={cn(
            "shrink-0 rounded-md border px-3 py-2 text-[13px] font-medium transition-colors sm:py-1.5",
            range === p.key
              ? "border-transparent bg-brand-700 text-white"
              : "border-ink-200 bg-white text-ink-600 hover:bg-ink-100 hover:text-ink-900",
          )}
        >
          {p.label}
        </button>
      ))}
      {showDates && (
        <div className="flex w-full items-center gap-1.5 sm:ml-1 sm:w-auto">
          {/*
            One day on its own.
            Picking a single date through the span below meant setting both
            boxes to the same value, and a mismatch between them quietly
            returned the wrong week.
          */}
          <label className="flex shrink-0 items-center gap-1.5 rounded-md border border-ink-200 bg-white px-2 py-1 text-[13px] text-ink-600">
            <span className="text-xs text-ink-400">One day</span>
            <input
              type="date" value={from === to ? from : ""}
              onChange={(e) => push({ range: "custom", from: e.target.value, to: e.target.value })}
              className="h-7 rounded border-0 bg-transparent p-0 text-[13px] text-ink-800 focus:outline-none"
            />
          </label>
          <span className="hidden text-xs text-ink-300 sm:inline">|</span>
          <input
            type="date" value={from} max={to}
            onChange={(e) => push({ range: "custom", from: e.target.value, to })}
            className="h-9 w-full rounded-md border border-ink-300 bg-white px-2 text-[13px] text-ink-800 focus:border-brand-500 focus:outline-none sm:h-8 sm:w-auto"
          />
          <span className="text-xs text-ink-400">to</span>
          <input
            type="date" value={to} min={from}
            onChange={(e) => push({ range: "custom", from, to: e.target.value })}
            className="h-9 w-full rounded-md border border-ink-300 bg-white px-2 text-[13px] text-ink-800 focus:border-brand-500 focus:outline-none sm:h-8 sm:w-auto"
          />
        </div>
      )}
    </div>
  );
}
