// A database filter is only a broad prefilter; the dispatch date read from the
// Drive folder path stays the authority for every total.
//
// The path is the only place the dispatch date lives, so narrowing a range used
// to mean matching a regex against the path of every order — a sequential scan
// that took eight seconds and ran again for each 1,000-row page. `orders` and
// `order_parcel_labels` now carry the path's `YYYY / MONTH` folders as an
// indexed `dispatch_month` column, so the database can jump to the right months
// and code can settle the exact day.
const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];

export type DispatchScope = {
  /** The `YYYY / MONTH` folders the range touches, as `dispatch_month` stores them. */
  monthKeys: string[];
};

/** Ranges longer than 62 days fall back to the full-history read (returns null). */
export function dispatchScope(from: string, to: string): DispatchScope | null {
  const a = Date.parse(`${from}T00:00:00Z`), b = Date.parse(`${to}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b) || b < a || (b - a) / 864e5 + 1 > 62) return null;

  const months = new Set<string>();
  for (let t = a; t <= b; t += 864e5) {
    const d = new Date(t), year = d.getUTCFullYear(), month = d.getUTCMonth() + 1;
    // Both spellings, because a Drive folder may be named DECEMBER or 12.
    months.add(`${year}-${MONTHS[month - 1]}`);
    months.add(`${year}-${String(month).padStart(2, "0")}`);
    months.add(`${year}-${month}`);
  }
  return { monthKeys: [...months] };
}
