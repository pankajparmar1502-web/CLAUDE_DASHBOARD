/**
 * Stock is computed, never stored: manual stock-in, damage and adjustments,
 * minus the Master-SKU units actually dispatched since the item's tracking
 * date, plus resellable returns. Cancelled orders never consume stock; a
 * damaged return stays a loss.
 */
export type Item = {
  id: string; name: string; unit: string;
  bag_size: number | null; low_stock: number; tracking_from: string;
};
export type Movement = { item_id: string; movement_date: string; qty: number; kind: "purchase" | "adjust" | "damage" };
export type Link = { sku: string; item_id: string; qty_per_unit: number };

export type Dispatch = { master: string | null; day: string; qty: number };
export type ReturnEvent = { master: string | null; day: string; qty: number; resellable: boolean };

export type Stock = {
  item: Item;
  added: number; adjusted: number; damaged: number;
  dispatched: number; returned: number; current: number;
  bags: number | null; linkedSkus: string[];
};

export function computeStock(
  items: Item[], movements: Movement[], links: Link[],
  dispatches: Dispatch[], returns: ReturnEvent[],
): Stock[] {
  const bySku = new Map<string, Link[]>();
  for (const l of links) {
    const list = bySku.get(l.sku) ?? [];
    list.push(l);
    bySku.set(l.sku, list);
  }

  const added = new Map<string, number>();
  const adjusted = new Map<string, number>();
  const damaged = new Map<string, number>();
  for (const m of movements) {
    const target = m.kind === "purchase" ? added : m.kind === "damage" ? damaged : adjusted;
    target.set(m.item_id, (target.get(m.item_id) ?? 0) + Math.abs(Number(m.qty)) * (m.kind === "adjust" ? Math.sign(Number(m.qty)) : 1));
  }

  const trackingFrom = new Map(items.map((i) => [i.id, i.tracking_from]));
  const dispatched = new Map<string, number>();
  for (const d of dispatches) {
    if (!d.master) continue;
    for (const link of bySku.get(d.master) ?? []) {
      const start = trackingFrom.get(link.item_id);
      if (!start || d.day < start) continue;
      dispatched.set(link.item_id, (dispatched.get(link.item_id) ?? 0) + d.qty * Number(link.qty_per_unit));
    }
  }

  const returned = new Map<string, number>();
  const damagedReturns = new Map<string, number>();
  for (const r of returns) {
    if (!r.master) continue;
    for (const link of bySku.get(r.master) ?? []) {
      const start = trackingFrom.get(link.item_id);
      if (!start || r.day < start) continue;
      const target = r.resellable ? returned : damagedReturns;
      target.set(link.item_id, (target.get(link.item_id) ?? 0) + r.qty * Number(link.qty_per_unit));
    }
  }

  const linkedBySku = new Map<string, string[]>();
  for (const l of links) {
    const list = linkedBySku.get(l.item_id) ?? [];
    list.push(l.sku);
    linkedBySku.set(l.item_id, list);
  }

  return items.map((item) => {
    const a = added.get(item.id) ?? 0;
    const adj = adjusted.get(item.id) ?? 0;
    const dmg = (damaged.get(item.id) ?? 0) + (damagedReturns.get(item.id) ?? 0);
    const out = dispatched.get(item.id) ?? 0;
    const back = returned.get(item.id) ?? 0;
    const current = a + adj + back - out - (damaged.get(item.id) ?? 0);
    return {
      item, added: a, adjusted: adj, damaged: dmg,
      dispatched: out, returned: back,
      current: Math.round(current * 1000) / 1000,
      bags: item.bag_size ? Math.round((current / Number(item.bag_size)) * 10) / 10 : null,
      linkedSkus: linkedBySku.get(item.id) ?? [],
    };
  });
}

export const isLow = (s: Stock) => s.current <= Number(s.item.low_stock);
