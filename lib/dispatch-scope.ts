// A database filter is only a broad prefilter; the dispatch date read from the
// Drive folder path stays the authority for every total.
const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
const SPACE = "[[:space:]]";
const BEFORE = `(^|${SPACE}+/${SPACE}+)`;
const AFTER = `${SPACE}+/${SPACE}`;
const num = (n: number) => (n < 10 ? `0?${n}` : String(n));

export type DispatchScope = {
  datedFolder: string;
  months: { year: number; month: string; monthFolder: string; dayFolder: string }[];
};

/** Ranges longer than 62 days fall back to the full-history read (returns null). */
export function dispatchScope(from: string, to: string): DispatchScope | null {
  const a = Date.parse(`${from}T00:00:00Z`), b = Date.parse(`${to}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b) || b < a || (b - a) / 864e5 + 1 > 62) return null;
  const byMonth = new Map<string, { year: number; month: number; days: number[] }>();
  for (let t = a; t <= b; t += 864e5) {
    const d = new Date(t), year = d.getUTCFullYear(), month = d.getUTCMonth() + 1;
    const key = `${year}-${month}`;
    let group = byMonth.get(key);
    if (!group) { group = { year, month, days: [] }; byMonth.set(key, group); }
    group.days.push(d.getUTCDate());
  }
  const groups = [...byMonth.values()].map((g) => ({ ...g, alt: `(${g.days.map(num).join("|")})` }));
  const dated = groups.map((g) => `${g.alt}[-/.]${num(g.month)}[-/.]${g.year}|${g.year}[-/.]${num(g.month)}[-/.]${g.alt}`).join("|");
  return {
    datedFolder: `${BEFORE}(${dated})${AFTER}`,
    months: groups.map((g) => ({
      year: g.year,
      month: `^(${MONTHS[g.month - 1]}|${num(g.month)})$`,
      // The same year-and-month pair read out of the path itself, for tables
      // that keep the Drive path but not the year and month as columns.
      monthFolder: `${BEFORE}${g.year}${AFTER}(${MONTHS[g.month - 1]}|${num(g.month)})${AFTER}`,
      dayFolder: `${BEFORE}${g.alt}${AFTER}`,
    })),
  };
}

export function orderScopeFilter(scope: DispatchScope): string {
  return [
    `drive_path.match."${scope.datedFolder}"`,
    ...scope.months.map((m) => `and(drive_year.eq.${m.year},drive_month.imatch."${m.month}",drive_path.match."${m.dayFolder}")`),
  ].join(",");
}

/**
 * The same prefilter for a table that has `drive_path` but no `drive_year` or
 * `drive_month` — `order_parcel_labels` is one. The year and month come out of
 * the path instead of their own columns, case-insensitively, because the Drive
 * folders are named DECEMBER as often as December.
 */
export function pathScopeFilter(scope: DispatchScope): string {
  return [
    `drive_path.match."${scope.datedFolder}"`,
    ...scope.months.map((m) => `and(drive_path.imatch."${m.monthFolder}",drive_path.match."${m.dayFolder}")`),
  ].join(",");
}
