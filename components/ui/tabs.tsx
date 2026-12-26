"use client";
import * as React from "react";
import { cn } from "@/lib/utils";

/**
 * Pill tabs, controlled by the parent so pages can keep tab state in the URL.
 * The strip sits in its own inset track, which keeps the unselected pills from
 * reading as a row of loose buttons.
 */
export function TabStrip<T extends string>({ tabs, value, onChange, className }: {
  tabs: { value: T; label: React.ReactNode; count?: number; sub?: string }[];
  value: T;
  onChange: (v: T) => void;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "scrollbar-thin -mx-4 flex max-w-full items-center gap-1 overflow-x-auto px-4 py-1 sm:mx-0 sm:inline-flex sm:flex-wrap",
        "sm:rounded-card sm:border sm:border-ink-200 sm:bg-ink-100/70 sm:px-1",
        className,
      )}
      role="tablist"
    >
      {tabs.map((t) => {
        const active = t.value === value;
        return (
          <button
            key={t.value}
            role="tab"
            aria-selected={active}
            onClick={() => onChange(t.value)}
            className={cn(
              "inline-flex shrink-0 items-center gap-1.5 rounded-[9px] border border-ink-200 px-3 py-2 text-[13px] font-medium sm:border-0 sm:px-3.5 sm:py-1.5",
              "transition-[background-color,color,box-shadow] duration-150",
              active
                ? "border-brand-600 bg-brand-600 text-white shadow-card"
                : "bg-white text-ink-600 hover:bg-white hover:text-ink-900 sm:bg-transparent",
            )}
          >
            {t.label}
            {t.count !== undefined && (
              <span className={cn("tabular text-[11px]", active ? "text-white/70" : "text-ink-400")}>
                {t.count.toLocaleString("en-IN")}
              </span>
            )}
            {/* A second, quieter figure for the same tab — the rows counted
                another way, where one way alone would mislead. */}
            {t.sub ? (
              <span className={cn("text-[11px]", active ? "text-white/60" : "text-ink-400")}>
                {t.sub}
              </span>
            ) : null}
          </button>
        );
      })}
    </div>
  );
}

/** Underlined section tabs, used inside Finance and Reports. */
export function UnderlineTabs<T extends string>({ tabs, value, onChange, className }: {
  tabs: { value: T; label: React.ReactNode }[];
  value: T;
  onChange: (v: T) => void;
  className?: string;
}) {
  return (
    <div className={cn("scrollbar-thin -mx-4 flex items-center gap-5 overflow-x-auto border-b border-ink-200 px-4 sm:mx-0 sm:flex-wrap sm:gap-6 sm:px-0", className)} role="tablist">
      {tabs.map((t) => {
        const active = t.value === value;
        return (
          <button
            key={t.value}
            role="tab"
            aria-selected={active}
            onClick={() => onChange(t.value)}
            className={cn(
              "-mb-px shrink-0 whitespace-nowrap border-b-2 pb-3 pt-1 text-sm font-medium transition-colors duration-150",
              active ? "border-brand-600 text-brand-700" : "border-transparent text-ink-500 hover:border-ink-300 hover:text-ink-800",
            )}
          >
            {t.label}
          </button>
        );
      })}
    </div>
  );
}
