"use client";
import { rupees, count } from "@/lib/utils";

/** One palette for the whole screen, so a colour means the same on every chart. */
export const FIN = {
  spend: "#6d5bb5",
  short: "#b4401a",
  over: "#3c5a24",
  neutral: "#716c61",
  stack: ["#253817", "#3c5a24", "#5e8437", "#a5c384", "#b8923f", "#b4401a"],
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

/* ── Overview charts ──────────────────────────────────────────────────── */

/**
 * A line small enough to sit inside a card.
 *
 * No axes and no labels: its job is the shape of the last few weeks, and the
 * exact figure is already printed above it.
 */
export function Spark({ values, colour = FIN.over, height = 26 }: {
  values: number[]; colour?: string; height?: number;
}) {
  if (values.length < 2) return <div style={{ height }} />;
  const lo = Math.min(...values), hi = Math.max(...values);
  const span = hi - lo || 1;
  const step = 100 / (values.length - 1);
  const pts = values.map((v, i) => `${(i * step).toFixed(2)},${(100 - ((v - lo) / span) * 100).toFixed(2)}`);
  return (
    <svg viewBox="0 0 100 100" preserveAspectRatio="none" style={{ height }} className="mt-1.5 w-full">
      <polyline points={pts.join(" ")} fill="none" stroke={colour} strokeWidth={3}
        vectorEffect="non-scaling-stroke" strokeLinejoin="round" strokeLinecap="round" />
    </svg>
  );
}

export type Series = { key: string; label: string; colour: string; kind: "bar" | "line" };

/**
 * The daily picture: bars for the money that moved, lines for what was taken.
 *
 * Bars and lines share one scale on purpose. Deductions against revenue only
 * mean something side by side, and a second axis invites the reader to see a
 * crossing where there is none.
 */
export function DayChart({ rows, series, on, height = 260 }: {
  rows: { day: string; [k: string]: number | string }[];
  series: Series[]; on: string[]; height?: number;
}) {
  const live = series.filter((s) => on.includes(s.key));
  if (!rows.length || !live.length) {
    return <p className="py-10 text-center text-sm text-ink-500">Nothing to plot for this range.</p>;
  }

  const top = Math.max(1, ...rows.flatMap((r) => live.map((s) => Number(r[s.key] ?? 0))));
  const bars = live.filter((s) => s.kind === "bar");
  const lines = live.filter((s) => s.kind === "line");
  const slot = 100 / rows.length;
  const y = (v: number) => 100 - (v / top) * 100;

  return (
    <div className="relative" style={{ height }}>
      <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="h-full w-full">
        {[25, 50, 75].map((g) => (
          <line key={g} x1={0} x2={100} y1={g} y2={g} stroke="#e7e3da" strokeWidth={1}
            vectorEffect="non-scaling-stroke" />
        ))}
        {bars.map((s, si) => rows.map((r, i) => {
          const v = Number(r[s.key] ?? 0);
          const w = (slot * 0.62) / bars.length;
          const x = i * slot + slot * 0.19 + si * w;
          return <rect key={`${s.key}-${i}`} x={x} y={y(v)} width={w} height={Math.max(0, 100 - y(v))} fill={s.colour} />;
        }))}
        {lines.map((s) => (
          <polyline key={s.key} fill="none" stroke={s.colour} strokeWidth={2}
            vectorEffect="non-scaling-stroke" strokeLinejoin="round"
            points={rows.map((r, i) => `${i * slot + slot / 2},${y(Number(r[s.key] ?? 0))}`).join(" ")} />
        ))}
      </svg>

      {/* Hover targets sit above the drawing: an SVG scaled on both axes
          distorts anything you try to put inside it, tooltips included. */}
      <div className="absolute inset-0 flex">
        {rows.map((r, i) => (
          <div key={i} className="group relative flex-1">
            <div className="absolute inset-0 group-hover:bg-ink-900/5" />
            <div className="pointer-events-none absolute bottom-full left-1/2 z-10 mb-1 hidden w-max -translate-x-1/2 rounded-md border border-ink-200 bg-white px-2.5 py-1.5 text-[11.5px] shadow-lift group-hover:block">
              <div className="font-semibold text-ink-800">{String(r.day)}</div>
              {live.map((s) => (
                <div key={s.key} className="flex items-center gap-1.5 text-ink-600">
                  <span className="h-1.5 w-1.5 rounded-full" style={{ background: s.colour }} />
                  {s.label} <span className="tabular font-medium text-ink-800">{rupees(Number(r[s.key] ?? 0))}</span>
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

/** Where the deductions went, as a share of the whole. */
export function Donut({ parts, size = 180 }: {
  parts: { label: string; value: number; colour: string }[]; size?: number;
}) {
  const live = parts.filter((p) => p.value > 0);
  const sum = live.reduce((a, p) => a + p.value, 0);
  if (!sum) return <p className="py-8 text-center text-sm text-ink-500">No deductions in this range.</p>;

  const r = 15.9154943092; // a circle of circumference 100, so each share is its own percentage
  let at = 25; // start at twelve o'clock
  return (
    <div className="flex flex-wrap items-center gap-5">
      <svg viewBox="0 0 42 42" style={{ width: size, height: size }} className="shrink-0">
        {live.map((p) => {
          const share = (p.value / sum) * 100;
          const el = (
            <circle key={p.label} cx={21} cy={21} r={r} fill="transparent" stroke={p.colour} strokeWidth={5.5}
              strokeDasharray={`${share} ${100 - share}`} strokeDashoffset={at} />
          );
          at -= share;
          return el;
        })}
      </svg>
      <ul className="min-w-[180px] flex-1 space-y-1">
        {live.sort((a, b) => b.value - a.value).map((p) => (
          <li key={p.label} className="flex items-center gap-2 text-[12.5px]">
            <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: p.colour }} />
            <span className="flex-1 truncate text-ink-600">{p.label}</span>
            <span className="tabular font-medium text-ink-800">{rupees(p.value)}</span>
            <span className="tabular w-10 text-right text-ink-500">{Math.round((p.value / sum) * 100)}%</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
