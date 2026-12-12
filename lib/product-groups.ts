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

/**
 * The number at the end of a Master SKU: metres for LATERAL 50, kilos for
 * VRMI 4.5, pieces for a 6"-10 QT pot. It is what separates one size of a
 * product from another, and the only thing a price can be scaled along.
 *
 * It says nothing about the unit — `(M) LEKA 0.9` is 900 grams and
 * `(M) LEKA 400` is 400 grams — so a ratio taken from it is a suggestion to
 * look at, never a figure to write by itself.
 */
export function sizeFromCode(code: string): number | null {
  const m = code.match(/([0-9]+(?:\.[0-9]+)?)[^0-9]*$/);
  const n = m ? Number(m[1]) : NaN;
  return Number.isFinite(n) && n > 0 ? n : null;
}

export type SizeSuggestion = {
  sku: string;
  size: number;
  current: number | null;
  suggested: number;
  /** Set when the two sizes look like different units, or the maths disagrees
   *  with a price already entered — both mean the figure must not be trusted. */
  warning: string | null;
};

/**
 * What the other sizes of a product would cost at the same rate per unit.
 *
 * The rate comes from the size being edited. Where a sibling already has a
 * price that the rate disagrees with by more than five times, or where the
 * sizes are so far apart that they are almost certainly quoted in different
 * units, the suggestion carries a warning and is not offered for applying.
 */
export function suggestSizePrices(
  fromCode: string, fromCost: number,
  siblings: { sku: string; purchase: number | null }[],
): { rate: number; rows: SizeSuggestion[] } | null {
  const size = sizeFromCode(fromCode);
  if (!size || !(fromCost > 0)) return null;
  const rate = fromCost / size;

  const rows: SizeSuggestion[] = [];
  for (const s of siblings) {
    const theirs = sizeFromCode(s.sku);
    if (!theirs) continue;
    const suggested = Math.round(rate * theirs * 100) / 100;
    const ratio = theirs / size;

    let warning: string | null = null;
    if (ratio > 50 || ratio < 0.02) {
      warning = "sizes look like different units";
    } else if (s.purchase && s.purchase > 0) {
      const off = suggested / s.purchase;
      if (off > 5 || off < 0.2) warning = "far from the price already saved";
    }
    rows.push({ sku: s.sku, size: theirs, current: s.purchase, suggested, warning });
  }
  rows.sort((a, b) => a.size - b.size);
  return rows.length ? { rate, rows } : null;
}
