/** Tiny className joiner — no dependency needed. */
export function cn(...parts: (string | false | null | undefined)[]): string {
  return parts.filter(Boolean).join(" ");
}

/** Indian-format rupees, e.g. 1,61,601.18 */
export function inr(value: number | null | undefined, decimals = 2): string {
  const n = Number(value ?? 0);
  if (!Number.isFinite(n)) return "0";
  return n.toLocaleString("en-IN", { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
}

export function rupees(value: number | null | undefined, decimals = 2): string {
  return `₹${inr(value, decimals)}`;
}

/** Plain integer with Indian grouping. */
export function count(value: number | null | undefined): string {
  return Number(value ?? 0).toLocaleString("en-IN");
}

export function num(value: unknown): number {
  const n = typeof value === "number" ? value : parseFloat(String(value ?? ""));
  return Number.isFinite(n) ? n : 0;
}
