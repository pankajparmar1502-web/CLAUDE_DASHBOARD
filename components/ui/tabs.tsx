"use client";
import * as React from "react";
import { cn } from "@/lib/utils";

/** Pill tab strip. Controlled by the parent so pages can keep tab state in the URL. */
export function TabStrip<T extends string>({ tabs, value, onChange, className }: {
  tabs: { value: T; label: React.ReactNode; count?: number }[];
  value: T;
  onChange: (v: T) => void;
  className?: string;
}) {
  return (
    <div className={cn("flex flex-wrap items-center gap-1.5", className)} role="tablist">
      {tabs.map((t) => {
        const active = t.value === value;
        return (
          <button
            key={t.value}
            role="tab"
            aria-selected={active}
            onClick={() => onChange(t.value)}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-[13px] font-medium transition-colors",
              active
                ? "border-transparent bg-brand-700 text-white"
                : "border-ink-200 bg-white text-ink-600 hover:bg-ink-100 hover:text-ink-900",
            )}
          >
            {t.label}
            {t.count !== undefined && (
              <span className={cn("tabular text-[11px]", active ? "text-white/75" : "text-ink-400")}>
                ({t.count.toLocaleString("en-IN")})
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
    <div className={cn("flex flex-wrap items-center gap-5 border-b border-ink-200", className)} role="tablist">
      {tabs.map((t) => {
        const active = t.value === value;
        return (
          <button
            key={t.value}
            role="tab"
            aria-selected={active}
            onClick={() => onChange(t.value)}
            className={cn(
              "-mb-px border-b-2 pb-2.5 pt-1 text-sm font-medium transition-colors",
              active ? "border-brand-700 text-brand-800" : "border-transparent text-ink-500 hover:text-ink-800",
            )}
          >
            {t.label}
          </button>
        );
      })}
    </div>
  );
}
