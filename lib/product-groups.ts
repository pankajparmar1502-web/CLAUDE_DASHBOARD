/**
 * One product, several sizes.
 *
 * A Master SKU is a size: (I) LATERAL 25, 30, 50 and 300 are one pipe sold by
 * the metre. `master_skus.product_group` names the product each size belongs
 * to, and this folds a list of rows along it.
 *
 * It only changes how a list reads. Stock, price, parcel size and every SKU
 * mapping stay on the size that owns them, because a 25 m pipe and a 300 m pipe
 * are different things to hold and to price. A parent row may add up what is
 * genuinely additive — orders, units, photos — and must say "per size" for
 * anything that is not.
 */
export type ProductGroup<T> = { key: string; product: string | null; rows: T[] };

export function groupByProduct<T>(
  rows: T[],
  productOf: (row: T) => string | null,
  idOf: (row: T) => string,
  on = true,
): ProductGroup<T>[] {
  if (!on) return rows.map((r) => ({ key: idOf(r), product: null, rows: [r] }));

  const seen = new Map<string, T[]>();
  const out: ProductGroup<T>[] = [];
  for (const row of rows) {
    const product = productOf(row);
    if (!product) { out.push({ key: idOf(row), product: null, rows: [row] }); continue; }
    const existing = seen.get(product);
    if (existing) { existing.push(row); continue; }
    const fresh = [row];
    seen.set(product, fresh);
    out.push({ key: `product:${product}`, product, rows: fresh });
  }
  // A family the filters have cut down to one size is not worth a parent row.
  return out.map((g) => (g.rows.length > 1 ? g : { key: idOf(g.rows[0]!), product: null, rows: g.rows }));
}

/** How many lines a list will show once sizes are folded in. */
export function productCount<T>(rows: T[], productOf: (row: T) => string | null, idOf: (row: T) => string): number {
  return new Set(rows.map((r) => productOf(r) ?? `solo:${idOf(r)}`)).size;
}
