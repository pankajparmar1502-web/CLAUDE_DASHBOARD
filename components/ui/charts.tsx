"use client";
import { count } from "@/lib/utils";

export type Slice = { name: string; value: number; colour: string };

const TAU = Math.PI * 2;

/**
 * A donut, for a whole split into a few parts. It carries the headline figure
 * in the middle, because the question a donut usually answers is "how much of
 * the total is this" and the total belongs on the same picture.
 */
export function Donut({ slices, centreLabel, centreValue, size = 164 }: {
  slices: Slice[]; centreLabel: string; centreValue: string; size?: number;
}) {
  const parts = slices.filter((s) => s.value > 0);
  const total = parts.reduce((a, s) => a + s.value, 0);
  const r = size / 2;
  const inner = r * 0.62;
  let from = -Math.PI / 2;

  const arc = (slice: Slice) => {
    const sweep = (slice.value / total) * TAU;
    const to = from + sweep;
    const point = (angle: number, radius: number) => `${r + radius * Math.cos(angle)} ${r + radius * Math.sin(angle)}`;
    // A single slice covering the whole circle cannot be drawn as one arc.
    const big = sweep > Math.PI ? 1 : 0;
    const d = sweep >= TAU - 0.0001
      ? `M ${point(from, r)} A ${r} ${r} 0 1 1 ${point(from + Math.PI, r)} A ${r} ${r} 0 1 1 ${point(from, r)} ` +
        `M ${point(from, inner)} A ${inner} ${inner} 0 1 0 ${point(from + Math.PI, inner)} A ${inner} ${inner} 0 1 0 ${point(from, inner)} Z`
      : `M ${point(from, r)} A ${r} ${r} 0 ${big} 1 ${point(to, r)} L ${point(to, inner)} A ${inner} ${inner} 0 ${big} 0 ${point(from, inner)} Z`;
    from = to;
    return d;
  };

  return (
    <div className="flex flex-wrap items-center gap-5">
      <div className="relative shrink-0" style={{ width: size, height: size }}>
        {total > 0 ? (
          <svg width={size} height={size} role="img" aria-label={`${centreLabel}: ${centreValue}`}>
            {parts.map((s) => (
              <path key={s.name} d={arc(s)} fill={s.colour} fillRule="evenodd">
                <title>{`${s.name}: ${count(s.value)}`}</title>
              </path>
            ))}
          </svg>
        ) : (
          <div className="h-full w-full rounded-full border-[18px] border-ink-100" />
        )}
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
          <span className="tabular text-[20px] font-semibold leading-none text-ink-900">{centreValue}</span>
          <span className="mt-1 max-w-[6.5rem] text-center text-[11px] leading-tight text-ink-500">{centreLabel}</span>
        </div>
      </div>

      <ul className="min-w-40 flex-1 space-y-1.5">
        {parts.map((s) => (
          <li key={s.name} className="flex items-center gap-2 text-[13px]">
            <span className="h-2.5 w-2.5 shrink-0 rounded-sm" style={{ background: s.colour }} />
            <span className="flex-1 truncate text-ink-700">{s.name}</span>
            <span className="tabular font-medium text-ink-900">{count(s.value)}</span>
            <span className="tabular w-9 text-right text-[12px] text-ink-400">
              {total ? `${Math.round((s.value / total) * 100)}%` : "—"}
            </span>
          </li>
        ))}
        {!parts.length ? <li className="text-[13px] text-ink-500">Nothing to show yet.</li> : null}
      </ul>
    </div>
  );
}

/**
 * How far along each requirement is, as its own filled bar. Useful where the
 * question is not "which is biggest" but "how much is still missing", because
 * each bar is read against the same whole rather than against each other.
 */
export function ProgressRows({ rows, total, colour = "#3c5a24" }: {
  rows: { name: string; done: number }[]; total: number; colour?: string;
}) {
  if (!total) return <p className="py-8 text-center text-sm text-ink-500">Nothing to measure yet.</p>;
  return (
    <ul className="space-y-2.5">
      {rows.map((r) => {
        const pct = Math.round((r.done / total) * 100);
        return (
          <li key={r.name} className="grid grid-cols-[5.5rem_1fr_6rem] items-center gap-2 sm:grid-cols-[9rem_1fr_7rem] sm:gap-3">
            <span className="truncate text-[13px] text-ink-700">{r.name}</span>
            <span className="h-2.5 overflow-hidden rounded-full bg-ink-100">
              <span className="block h-full rounded-full transition-[width]" style={{ width: `${pct}%`, background: colour }} />
            </span>
            <span className="tabular text-right text-[13px] text-ink-700">
              <strong className="text-ink-900">{count(r.done)}</strong>
              <span className="text-ink-400"> / {count(total)}</span>
              <span className="ml-1.5 text-[12px] text-ink-500">{pct}%</span>
            </span>
          </li>
        );
      })}
    </ul>
  );
}

export type StackRow = { name: string; parts: { key: string; value: number }[] };

/**
 * One bar per row, each split into the same parts and all drawn to the same
 * scale, so both the size of a row and its make-up can be compared down the
 * column.
 */
export function StackedRows({ rows, keys, colours, limit = 10, empty }: {
  rows: StackRow[]; keys: string[]; colours: Record<string, string>; limit?: number; empty?: string;
}) {
  const sized = rows
    .map((r) => ({ ...r, total: r.parts.reduce((a, p) => a + p.value, 0) }))
    .filter((r) => r.total > 0)
    .sort((a, b) => b.total - a.total)
    .slice(0, limit);
  if (!sized.length) return <p className="py-8 text-center text-sm text-ink-500">{empty ?? "Nothing to show yet."}</p>;
  const top = Math.max(...sized.map((r) => r.total), 1);

  return (
    <div className="space-y-3">
      <ul className="space-y-2">
        {sized.map((r) => (
          <li key={r.name} className="grid grid-cols-[6rem_1fr_3.5rem] items-center gap-2 sm:grid-cols-[9rem_1fr_3.5rem] sm:gap-3">
            <span className="truncate text-[13px] text-ink-700" title={r.name}>{r.name}</span>
            <span className="flex h-4 overflow-hidden rounded" style={{ width: `${(r.total / top) * 100}%` }}>
              {keys.map((k) => {
                const v = r.parts.find((p) => p.key === k)?.value ?? 0;
                if (v <= 0) return null;
                return <span key={k} title={`${k}: ${count(v)}`}
                  style={{ width: `${(v / r.total) * 100}%`, background: colours[k] ?? "#716c61" }} />;
              })}
            </span>
            <span className="tabular text-right text-[13px] font-medium text-ink-900">{count(r.total)}</span>
          </li>
        ))}
      </ul>
      <ul className="flex flex-wrap gap-x-4 gap-y-1">
        {keys.map((k) => (
          <li key={k} className="flex items-center gap-1.5 text-[12px] text-ink-600">
            <span className="h-2.5 w-2.5 rounded-sm" style={{ background: colours[k] ?? "#716c61" }} />{k}
          </li>
        ))}
      </ul>
    </div>
  );
}
