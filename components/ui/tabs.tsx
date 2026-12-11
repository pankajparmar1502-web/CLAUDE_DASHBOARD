"use client";
import * as React from "react";
import { cn } from "@/lib/utils";

/**
 * Pill tabs, controlled by the parent so pages can keep tab state in the URL.
 * The strip sits in its own inset track, which keeps the unselected pills from
 * reading as a row of loose buttons.
 */
export function TabStrip<T extends string>({ tabs, value, onChange, className }: {
  tabs: { value: T; label: React.ReactNode; count?: number }[];
  value: T;
  onChange: (v: T) => void;
  className?: string;
}) {
  return (
    <div
      className={cn("inline-flex max-w-full flex-wrap items-center gap-1 rounded-card border border-ink-200 bg-ink-100/70 p-1", className)}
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
              "inline-flex items-center gap-1.5 rounded-[9px] px-3.5 py-1.5 text-[13px] font-medium",
              "transition-[background-color,color,box-shadow] duration-150",
              active
                ? "bg-brand-600 text-white shadow-card"
                : "text-ink-600 hover:bg-white hover:text-ink-900",
            )}
          >
            {t.label}
            {t.count !== undefined && (
              <span className={cn("tabular text-[11px]", active ? "text-white/70" : "text-ink-400")}>
                {t.count.toLocaleString("en-IN")}
              </span>
            )}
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
    <div className={cn("flex flex-wrap items-center gap-6 border-b border-ink-200", className)} role="tablist">
      {tabs.map((t) => {
        const active = t.value === value;
        return (
          <button
            key={t.value}
            role="tab"
            aria-selected={active}
            onClick={() => onChange(t.value)}
            className={cn(
              "-mb-px border-b-2 pb-3 pt-1 text-sm font-medium transition-colors duration-150",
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
