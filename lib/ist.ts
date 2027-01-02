/** All dashboard dates are IST calendar days (YYYY-MM-DD). */
export const IST_OFFSET_MS = 5.5 * 3600e3;

export function istDate(ts: string | Date | null | undefined): string | null {
  if (!ts) return null;
  const t = ts instanceof Date ? ts.getTime() : Date.parse(ts);
  return Number.isNaN(t) ? null : new Date(t + IST_OFFSET_MS).toISOString().slice(0, 10);
}

export function istToday(): string {
  return new Date(Date.now() + IST_OFFSET_MS).toISOString().slice(0, 10);
}

export function addDays(day: string, delta: number): string {
  return new Date(Date.parse(day + "T00:00:00Z") + delta * 864e5).toISOString().slice(0, 10);
}

export function monthStart(day: string): string {
  return day.slice(0, 8) + "01";
}

export function inRange(d: string | null | undefined, from: string, to: string): boolean {
  return !!d && d >= from && d <= to;
}

export type RangeKey = "today" | "yesterday" | "last7" | "month" | "all" | "custom";

/** Resolve a named range to inclusive IST day bounds. "all" starts at the first order. */
export function resolveRange(key: RangeKey, from?: string, to?: string): { from: string; to: string } {
  const today = istToday();
  switch (key) {
    case "today": return { from: today, to: today };
    case "yesterday": { const y = addDays(today, -1); return { from: y, to: y }; }
    case "last7": return { from: addDays(today, -6), to: today };
    case "month": return { from: monthStart(today), to: today };
    case "all": return { from: "2000-01-01", to: today };
    default: return { from: from || today, to: to || today };
  }
}

const DMY = /^(\d{2})[-/](\d{2})[-/](\d{4})$/;

/** Drive folder names are DD-MM-YYYY (sometimes DD/MM/YYYY). Returns YYYY-MM-DD or null. */
export function driveFolderDate(name: string): string | null {
  const m = DMY.exec(name.trim());
  if (!m) return null;
  const [, d, mo, y] = m;
  const iso = `${y}-${mo}-${d}`;
  return Number.isNaN(Date.parse(iso + "T00:00:00Z")) ? null : iso;
}

/** "2026 / DECEMBER / 08-12-2026 / FLIPKART / VRIKSHAA" -> 2026-12-08 */
export function dispatchDateFromPath(path: string | null | undefined): string | null {
  if (!path) return null;
  for (const part of path.split("/")) {
    const d = driveFolderDate(part);
    if (d) return d;
  }
  return null;
}

export function prettyDay(day: string | null | undefined): string {
  if (!day) return "—";
  const t = Date.parse(day + "T00:00:00Z");
  if (Number.isNaN(t)) return day;
  return new Date(t).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric", timeZone: "UTC" });
}

export function prettyDateTime(ts: string | null | undefined): string {
  if (!ts) return "—";
  const t = Date.parse(ts);
  if (Number.isNaN(t)) return "—";
  return new Date(t).toLocaleString("en-GB", {
    day: "2-digit", month: "short", year: "numeric",
    hour: "2-digit", minute: "2-digit", hour12: true, timeZone: "Asia/Kolkata",
  }) + " IST";
}

/**
 * How far back a fee claim is still worth raising.
 *
 * Marketplaces will not reopen a settlement from months ago, so reading those
 * lines costs bandwidth and changes nothing. Ninety days is deliberately
 * generous: narrow it once the real window is known.
 */
export const CLAIM_WINDOW_DAYS = 90;

/**
 * How long after the settlement a claim can still be filed, by marketplace.
 *
 * Flipkart refuses a claim raised more than thirty days after the settlement
 * it disputes, so offering those is worse than useless: the work is done and
 * the claim is dead on arrival. Lines are still read for the wider window
 * above, because the figures remain worth seeing — only the recommendation
 * to raise a ticket stops.
 */
export const CLAIM_DEADLINE_DAYS: Record<string, number> = { Flipkart: 30 };

/** Whether a settlement of this date can still be claimed on this platform. */
export function withinClaimDeadline(platform: string | null, paymentDate: string | null): boolean {
  const days = CLAIM_DEADLINE_DAYS[platform ?? ""];
  if (!days || !paymentDate) return true;
  return paymentDate >= sinceDays(days);
}

/** The earliest payment date still worth reading, as YYYY-MM-DD. */
export function sinceDays(days: number): string {
  const d = new Date(`${istToday()}T00:00:00+05:30`);
  d.setDate(d.getDate() - days);
  return d.toISOString().slice(0, 10);
}
