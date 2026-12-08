// Duplicate orders: same order number, different tracking (AWB) = separate
// dispatched parcels. Each distinct AWB counts as one dispatched order, and a
// return removes only its own parcel.
export type Label = { order_number: string; awb: string };
type Ret = { order_id: string | null; awb?: string | null; restored_at?: string | null };

export const normAwb = (v: string | null | undefined) => (v ?? "").replace(/\s+/g, "").toUpperCase();

export function parcelAwbMap(labels: Label[]): Map<string, Set<string>> {
  const map = new Map<string, Set<string>>();
  for (const l of labels) {
    const awb = normAwb(l.awb);
    if (!awb) continue;
    const key = normAwb(l.order_number);
    const set = map.get(key) ?? new Set<string>();
    set.add(awb);
    map.set(key, set);
  }
  return map;
}

export function expandParcels<T extends { id: string; order_number: string; awb?: string | null }>(
  orders: T[], awbs: Map<string, Set<string>>, returns: Ret[] = [],
): (T & { parcel_awb: string | null; parcel_key: string })[] {
  const byOrder = new Map<string, (string | null)[]>();
  for (const r of returns) {
    if (r.restored_at || !r.order_id) continue;
    const list = byOrder.get(r.order_id) ?? [];
    list.push(normAwb(r.awb) || null);
    byOrder.set(r.order_id, list);
  }
  const out: (T & { parcel_awb: string | null; parcel_key: string })[] = [];
  for (const o of orders) {
    const own = normAwb(o.awb);
    const set = new Set<string>(own ? [own] : []);
    for (const a of awbs.get(normAwb(o.order_number)) ?? []) set.add(a);
    let list: (string | null)[] = set.size ? [...set] : [null];
    for (const ret of byOrder.get(o.id) ?? []) {
      const i = ret && list.includes(ret) ? list.indexOf(ret) : 0;
      if (list.length) list = list.filter((_, j) => j !== i);
    }
    for (const a of list) out.push({ ...o, awb: a ?? o.awb ?? null, parcel_awb: a, parcel_key: `${o.id}:${a ?? ""}` });
  }
  return out;
}
