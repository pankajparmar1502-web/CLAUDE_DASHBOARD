"use client";
import { useId, useState, type CSSProperties } from "react";
import { count, rupees } from "@/lib/utils";

export type Metric = "orders" | "units" | "amount";
export type Totals = { orders: number; units: number; amount: number };
export const emptyTotals = (): Totals => ({ orders: 0, units: 0, amount: 0 });

export const METRIC_LABEL: Record<Metric, string> = { orders: "Orders", units: "Units", amount: "Amount" };
export const metricValue = (t: Totals, m: Metric) => (m === "orders" ? t.orders : m === "units" ? t.units : t.amount);
export const formatMetric = (v: number, m: Metric) => (m === "amount" ? rupees(v) : count(v));

/** Marketplace colours, fixed so a platform reads the same on every chart. */
export const PLATFORM_COLOUR: Record<string, string> = {
  Flipkart: "#2f7fc4",
  Meesho: "#b8427f",
  Amazon: "#b8923f",
};
export const colourFor = (platform: string) => PLATFORM_COLOUR[platform] ?? "#64748b";

export function MetricToggle({ value, onChange }: { value: Metric; onChange: (m: Metric) => void }) {
  return (
    <div className="flex items-center gap-1">
      {(["orders", "units", "amount"] as Metric[]).map((m) => (
        <button
          key={m}
          onClick={() => onChange(m)}
          className={m === value
            ? "rounded-md border border-transparent bg-brand-700 px-3 py-1.5 text-[13px] font-medium text-white"
            : "rounded-md border border-ink-200 bg-white px-3 py-1.5 text-[13px] font-medium text-ink-600 hover:bg-ink-100 hover:text-ink-900"}
        >{METRIC_LABEL[m]}</button>
      ))}
    </div>
  );
}

export function Legend({ platforms }: { platforms: string[] }) {
  return (
    <div className="flex flex-wrap items-center gap-4">
      {platforms.map((p) => (
        <span key={p} className="flex items-center gap-1.5 text-[13px] text-ink-700">
          <span className="h-2.5 w-2.5 rounded-full" style={{ background: colourFor(p) }} />
          {p}
        </span>
      ))}
    </div>
  );
}

/** A round number at or above the top of the tallest bar, so the axis reads cleanly. */
function niceMax(max: number) {
  if (max <= 0) return 1;
  const pow = 10 ** Math.floor(Math.log10(max));
  for (const step of [1, 1.25, 1.5, 2, 2.5, 3, 4, 5, 7.5, 10]) {
    if (max <= step * pow) return step * pow;
  }
  return 10 * pow;
}

export type DayColumn = { day: string; label: string; full: string; byPlatform: Record<string, Totals>; total: Totals };

/**
 * Dispatches per day, stacked by marketplace. Drawn by hand rather than with a
 * chart library: the shapes are simple, and this keeps the page free of a
 * dependency it would otherwise carry for two charts.
 */
export function DailyTrend({ days, platforms, metric, selected, onSelect }: {
  days: DayColumn[]; platforms: string[]; metric: Metric;
  selected: string | null; onSelect: (day: string | null) => void;
}) {
  const [hover, setHover] = useState<string | null>(null);
  if (!days.length) return <p className="py-10 text-center text-sm text-ink-500">Nothing dispatched in this range.</p>;

  const values = days.map((d) => metricValue(d.total, metric));
  const top = niceMax(Math.max(...values));
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((f) => Math.round(top * f));

  // The bar under the pointer wins; otherwise the day that is pinned by a
  // click stays open, so the figures do not vanish when the mouse leaves.
  const shownDay = hover ?? selected;
  const at = days.findIndex((d) => d.day === shownDay);
  const open = at >= 0 ? days[at] : null;
  const centre = ((at + 0.5) / days.length) * 100;
  const place: CSSProperties =
    centre < 25 ? { left: 0 } : centre > 75 ? { right: 0 } : { left: `${centre}%`, transform: "translateX(-50%)" };

  return (
    <div className="flex gap-2">
      <div className="relative h-56 w-14 shrink-0">
        {ticks.map((t, i) => (
          <span key={t} className="tabular absolute right-0 -translate-y-1/2 text-[11px] text-ink-400"
            style={{ bottom: `${(i / (ticks.length - 1)) * 100}%` }}>
            {metric === "amount" ? rupees(t) : count(t)}
          </span>
        ))}
      </div>

      <div className="min-w-0 flex-1">
        <div className="relative h-56" onMouseLeave={() => setHover(null)}>
          {open ? (
            <div className="pointer-events-none absolute bottom-full z-20 mb-2 w-max max-w-xs rounded-card border border-ink-200 bg-white p-3 shadow-lg"
              style={place}>
              <div className="text-[13px] font-semibold text-ink-900">
                {open.full.replace(/\s(\d{4})$/, " \u00b7 $1")}
              </div>
              <table className="mt-2 w-full text-[12px]">
                <tbody>
                  {platforms.map((p) => {
                    const t = open.byPlatform[p];
                    if (!t) return null;
                    return (
                      <tr key={p}>
                        <td className="whitespace-nowrap pr-3" style={{ color: colourFor(p) }}>{p}</td>
                        <td className="tabular whitespace-nowrap text-right text-ink-800">
                          {count(t.orders)} orders &middot; {count(t.units)} units &middot; {rupees(t.amount)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              <div className="mt-2 border-t border-ink-200 pt-2 text-[12px] font-semibold text-ink-900">
                Total {count(open.total.orders)} orders &middot; {count(open.total.units)} units &middot; {rupees(open.total.amount)}
              </div>
            </div>
          ) : null}
          {ticks.map((t, i) => (
            <span key={t} className="absolute inset-x-0 border-t border-dashed border-ink-200"
              style={{ bottom: `${(i / (ticks.length - 1)) * 100}%` }} />
          ))}
          <div className="absolute inset-0 flex items-end gap-1.5">
            {days.map((d) => {
              const isOn = selected === d.day;
              return (
                <button
                  key={d.day}
                  onMouseEnter={() => setHover(d.day)}
                  onFocus={() => setHover(d.day)}
                  onClick={() => onSelect(isOn ? null : d.day)}
                  className={`flex h-full min-w-0 flex-1 flex-col justify-end rounded-t transition-opacity ${selected && !isOn ? "opacity-40" : ""} hover:opacity-85`}
                >
                  {platforms.map((p) => {
                    const v = metricValue(d.byPlatform[p] ?? emptyTotals(), metric);
                    if (v <= 0) return null;
                    return <span key={p} style={{ height: `${(v / top) * 100}%`, background: colourFor(p) }} />;
                  })}
                </button>
              );
            })}
          </div>
        </div>
        {/*
          Across a long range there is no room for a label under every bar:
          sixty of them came out as "25 A…", "26 A…" and read as noise. Only
          about a dozen are drawn, spread evenly, and the rest keep their space
          so the labels stay under their own bars. The day under the pointer is
          always named in the panel above.
        */}
        <div className="mt-2 flex gap-1.5">
          {days.map((d, i) => {
            const every = Math.max(1, Math.ceil(days.length / 14));
            const show = selected === d.day || i % every === 0 || i === days.length - 1;
            return (
              <span key={d.day}
                className={`min-w-0 flex-1 truncate text-center text-[11px] ${selected === d.day ? "font-semibold text-ink-900" : "text-ink-500"}`}>
                {show ? d.label : "\u00a0"}
              </span>
            );
          })}
        </div>
      </div>
    </div>
  );
}

export type FirmRow = { firm: string; byPlatform: Record<string, Totals>; total: Totals };

/** One bar per firm, stacked by marketplace, longest first. */
export function FirmBars({ firms, platforms, metric }: {
  firms: FirmRow[]; platforms: string[]; metric: Metric;
}) {
  const id = useId();
  if (!firms.length) return <p className="py-10 text-center text-sm text-ink-500">Nothing to show for this day.</p>;
  const top = Math.max(...firms.map((f) => metricValue(f.total, metric)), 1);

  return (
    <ul className="space-y-2.5">
      {firms.map((f) => (
        <li key={`${id}-${f.firm}`} className="grid grid-cols-[5.5rem_1fr_5rem] items-center gap-2 sm:grid-cols-[8.5rem_1fr_5.5rem] sm:gap-3">
          <span className="truncate text-[13px] text-ink-700" title={f.firm}>{f.firm}</span>
          <span className="flex h-6 overflow-hidden rounded">
            {platforms.map((p) => {
              const v = metricValue(f.byPlatform[p] ?? emptyTotals(), metric);
              if (v <= 0) return null;
              return (
                <span key={p} style={{ width: `${(v / top) * 100}%`, background: colourFor(p) }}
                  title={`${p} ${formatMetric(v, metric)}`} />
              );
            })}
          </span>
          <span className="tabular text-right text-[13px] font-medium text-ink-900">
            {formatMetric(metricValue(f.total, metric), metric)}
          </span>
        </li>
      ))}
    </ul>
  );
}

export type RankRow = { name: string; total: Totals };

/**
 * A ranked list with the bar drawn behind the value, longest first. The bar and
 * the number carry the same figure, so there is no second chart repeating it,
 * and hovering a row shows all three measures at once.
 */
export function RankedBars({ rows, metric, colour, limit = 10, empty }: {
  rows: RankRow[]; metric: Metric; colour: string; limit?: number; empty?: string;
}) {
  const shown = [...rows]
    .sort((a, b) => metricValue(b.total, metric) - metricValue(a.total, metric))
    .slice(0, limit);
  if (!shown.length) return <p className="py-10 text-center text-sm text-ink-500">{empty ?? "Nothing to show yet."}</p>;

  const top = Math.max(...shown.map((r) => metricValue(r.total, metric)), 1);

  return (
    <ol className="divide-y divide-ink-100">
      {shown.map((r, i) => {
        const v = metricValue(r.total, metric);
        return (
          <li
            key={r.name}
            className="grid grid-cols-[1.25rem_6rem_1fr_4.5rem] items-center gap-2 py-2 sm:grid-cols-[1.25rem_11rem_1fr_5.5rem] sm:gap-3"
            title={`${r.name} — ${count(r.total.orders)} orders, ${count(r.total.units)} units, ${rupees(r.total.amount)}`}
          >
            <span className="tabular text-[12px] text-ink-400">{i + 1}</span>
            <span className="truncate text-[13px] font-medium text-ink-900">{r.name}</span>
            <span className="h-2 overflow-hidden rounded-full bg-ink-100">
              <span className="block h-full rounded-full" style={{ width: `${(v / top) * 100}%`, background: colour }} />
            </span>
            <span className="tabular text-right text-[13px] font-medium text-ink-900">{formatMetric(v, metric)}</span>
          </li>
        );
      })}
    </ol>
  );
}
