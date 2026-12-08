import { dispatchDateFromPath } from "@/lib/ist";

/** Whole-number percentages that always add up to 100 when the total is above zero. */
export function sharePercents(values: number[]): number[] {
  const total = values.reduce((a, b) => a + b, 0);
  if (!total) return values.map(() => 0);
  const raw = values.map((v) => (v * 100) / total);
  const out = raw.map(Math.floor);
  let left = 100 - out.reduce((a, b) => a + b, 0);
  const order = raw.map((r, i) => [r - Math.floor(r), i] as const).sort((a, b) => b[0] - a[0]);
  for (const [, i] of order) { if (left <= 0) break; out[i] = (out[i] ?? 0) + 1; left--; }
  return out;
}

export function tally<T>(rows: T[], key: (r: T) => string): Record<string, number> {
  const out: Record<string, number> = {};
  for (const r of rows) { const k = key(r); out[k] = (out[k] ?? 0) + 1; }
  return out;
}

type Groupable = {
  id: string; cluster_id?: string | null; address_norm?: string | null;
  customer_name?: string | null; pincode?: string | null; risk_score?: number | null;
};

/** Same related group, else same address and pincode, else same customer name and pincode. */
export function relatedKey(o: Groupable): string {
  if (o.cluster_id) return `c:${o.cluster_id}`;
  const pin = (o.pincode ?? "").trim();
  if (o.address_norm) return `a:${o.address_norm}|${pin}`;
  const name = (o.customer_name ?? "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  return name ? `n:${name}|${pin}` : `o:${o.id}`;
}

/** Orders to the same customer or address, grouped and ranked by highest score. */
export function groupRelated<T extends Groupable>(rows: T[]): T[][] {
  const map = new Map<string, T[]>();
  for (const r of rows) {
    const k = relatedKey(r);
    const g = map.get(k);
    if (g) g.push(r); else map.set(k, [r]);
  }
  const score = (r: T) => r.risk_score ?? 0;
  const groups = [...map.values()].map((g) => g.sort((a, b) => score(b) - score(a)));
  groups.sort((a, b) => (b.length > 1 ? 1 : 0) - (a.length > 1 ? 1 : 0) || score(b[0]!) - score(a[0]!) || b.length - a.length);
  return groups;
}

export type ParcelLabelRow = {
  order_number: string; awb: string; platform: string; drive_path: string | null;
};

const normalised = (v: string) => v.replace(/\s+/g, "").toUpperCase();

/**
 * One order number dispatched on the same day and platform under several
 * tracking numbers. Each group is a duplicate dispatch worth a human look.
 */
export function duplicateGroups(labels: ParcelLabelRow[], from: string, to: string): ParcelLabelRow[][] {
  const groups = new Map<string, Map<string, ParcelLabelRow>>();
  for (const label of labels) {
    const day = dispatchDateFromPath(label.drive_path);
    if (!day || day < from || day > to || !label.awb.trim()) continue;
    const key = JSON.stringify([day, normalised(label.platform), normalised(label.order_number)]);
    const parcels = groups.get(key) ?? new Map<string, ParcelLabelRow>();
    parcels.set(normalised(label.awb), label);
    groups.set(key, parcels);
  }
  return [...groups.values()].filter((g) => g.size > 1).map((g) => [...g.values()]);
}

/** Duplicate dispatches read as HIGH RISK on the dashboard until staff raise a ticket. */
export function duplicateRiskResolver(groups: ParcelLabelRow[][]) {
  const numbers = new Set(groups.flatMap((g) => (g[0] ? [normalised(g[0].order_number)] : [])));
  return <T extends { order_number: string; risk_level: string | null }>(order: T): T & { duplicate?: true } =>
    numbers.has(normalised(order.order_number)) ? { ...order, risk_level: "RED", duplicate: true as const } : order;
}

/** A raised ticket returns a flagged order to Normal; stored risk is never rewritten. */
export function ticketRiskResolver<T extends { risk_level: string | null; ticket_id?: string | null; ticket_status?: string | null }>(order: T): T {
  if (order.ticket_id && order.ticket_status === "OPEN") return { ...order, risk_level: "GREEN" };
  return order;
}
