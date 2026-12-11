"use client";
import { rupees, count } from "@/lib/utils";

/** One palette for the whole screen, so a colour means the same on every chart. */
export const FIN = {
  spend: "#6d5bb5",
  short: "#b4401a",
  over: "#176b4a",
  neutral: "#6b776e",
  stack: ["#0f422c", "#176b4a", "#228a5e", "#7cbe9e", "#d6a64a", "#b4401a"],
} as const;

export type BarItem = { name: string; value: number; note?: string };

/**
 * A ranked list with the bar drawn beside the figure, and each row's share of
 * the total. The share is what makes a column of rupees readable at a glance:
 * it answers "how much of it" without the reader doing the division.
 */
export function BarList({ items, colour = FIN.spend, limit = 10, money = true, empty }: {
  items: BarItem[]; colour?: string; limit?: number; money?: boolean; empty?: string;
}) {
  const rows = [...items].sort((a, b) => b.value - a.value).slice(0, limit);
  if (!rows.length) return <p className="py-8 text-center text-sm text-ink-500">{empty ?? "Nothing to show yet."}</p>;

  const top = Math.max(...rows.map((r) => Math.abs(r.value)), 1);
  const sum = items.reduce((a, r) => a + r.value, 0);
  const fmt = (v: number) => (money ? rupees(v) : count(v));

  return (
    <ul className="space-y-2">
      {rows.map((r) => (
        <li key={r.name} className="grid grid-cols-[5rem_1fr_5.5rem_2.5rem] items-center gap-2 sm:grid-cols-[11rem_1fr_6.5rem_3rem] sm:gap-3">
          <span className="truncate text-[13px] text-ink-700" title={r.name}>{r.name}</span>
          <span className="h-2.5 overflow-hidden rounded-full bg-ink-100">
            <span className="block h-full rounded-full" style={{ width: `${(Math.abs(r.value) / top) * 100}%`, background: colour }} />
          </span>
          <span className="tabular text-right text-[13px] font-medium text-ink-900">{fmt(r.value)}</span>
          <span className="tabular text-right text-[12px] text-ink-500">
            {sum > 0 ? `${Math.round((r.value / sum) * 100)}%` : "—"}
          </span>
        </li>
      ))}
    </ul>
  );
}

/**
 * Bars that run both ways from a centre line: short-recovered to the left in
 * red, over-recovered to the right in green. A plain sorted table hides which
 * SKUs are actually costing money; this puts them at the top and at the edge.
 */
export function DivergingBars({ items, limit = 12, empty }: {
  items: BarItem[]; limit?: number; empty?: string;
}) {
  const rows = [...items].sort((a, b) => Math.abs(b.value) - Math.abs(a.value)).slice(0, limit);
  if (!rows.length) return <p className="py-8 text-center text-sm text-ink-500">{empty ?? "Nothing to show yet."}</p>;
  const top = Math.max(...rows.map((r) => Math.abs(r.value)), 1);

  return (
    <ul className="space-y-2">
      {rows.map((r) => {
        const short = r.value < 0;
        const width = (Math.abs(r.value) / top) * 50;
        return (
          <li key={r.name} className="grid grid-cols-[5.5rem_1fr_6rem] items-center gap-2 sm:grid-cols-[11rem_1fr_7rem] sm:gap-3"
            title={r.note ? `${r.name} — ${r.note}` : r.name}>
            <span className="truncate text-[13px] text-ink-700">{r.name}</span>
            <span className="relative flex h-3 items-center">
              <span className="absolute inset-y-0 left-1/2 w-px bg-ink-300" />
              <span
                className="absolute h-2.5 rounded-sm"
                style={short
                  ? { right: "50%", width: `${width}%`, background: FIN.short }
                  : { left: "50%", width: `${width}%`, background: FIN.over }}
              />
            </span>
            <span className={`tabular text-right text-[13px] font-medium ${short ? "text-danger" : "text-ok"}`}>
              {rupees(r.value)}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

export type Segment = { name: string; value: number };

/**
 * Where one selling price goes, as a single bar split into its parts. The cost
 * stack is the thing that is genuinely hard to read as a row of numbers: this
 * shows which part of the price is purchase and which is margin.
 */
export function StackBar({ segments, total }: { segments: Segment[]; total: number }) {
  const parts = segments.filter((s) => s.value > 0);
  const sum = parts.reduce((a, s) => a + s.value, 0) || 1;

  return (
    <div className="space-y-2">
      <div className="flex h-7 overflow-hidden rounded-md">
        {parts.map((s, i) => (
          <span key={s.name}
            title={`${s.name} ${rupees(s.value)} (${Math.round((s.value / sum) * 100)}%)`}
            style={{ width: `${(s.value / sum) * 100}%`, background: FIN.stack[i % FIN.stack.length] }} />
        ))}
      </div>
      <ul className="flex flex-wrap gap-x-4 gap-y-1">
        {parts.map((s, i) => (
          <li key={s.name} className="flex items-center gap-1.5 text-[12px] text-ink-700">
            <span className="h-2.5 w-2.5 rounded-sm" style={{ background: FIN.stack[i % FIN.stack.length] }} />
            {s.name} <span className="tabular font-medium text-ink-900">{rupees(s.value)}</span>
            <span className="text-ink-400">{Math.round((s.value / sum) * 100)}%</span>
          </li>
        ))}
      </ul>
      <p className="tabular text-[13px] text-ink-600">
        Selling price <strong className="text-ink-900">{rupees(total)}</strong>
      </p>
    </div>
  );
}
