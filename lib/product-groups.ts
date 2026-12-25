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

/**
 * The same number, put on one scale so two sizes can be compared.
 *
 * The shop writes kilos with a decimal point and grams as a whole number, so
 * `(M) LEKA 0.9` is 900 g and `(M) LEKA 400` is 400 g. Read as plain numbers
 * those two look 444 times apart; read this way they are what they are, and a
 * price can be scaled from one to the other.
 *
 * A code with no decimal anywhere in its group is untouched, so metres and
 * pieces keep working exactly as before.
 */
export function comparableSize(code: string): number | null {
  const m = code.match(/([0-9]+(?:\.[0-9]+)?)\s*(kg|k)?[^0-9]*$/i);
  if (!m) return null;
  const n = Number(m[1]);
  if (!Number.isFinite(n) || n <= 0) return null;
  const kilos = m[1].includes(".") || Boolean(m[2]);
  return kilos ? n * 1000 : n;
}

export type SizeFigure = { current: number | null; suggested: number };

export type SizeSuggestion = {
  sku: string;
  size: number;
  purchase: SizeFigure | null;
  transport: SizeFigure | null;
  /** Set when the two sizes look like different units, or the maths disagrees
   *  with a figure already entered — both mean the row must not be trusted. */
  warning: string | null;
};

type Sibling = { sku: string; purchase: number | null; transport: number | null };

/**
 * What the other sizes of a product would cost at the same rate per unit.
 *
 * Purchase and transport both scale with size — a 300 m roll costs twelve times
 * a 25 m roll to buy and to carry — so both are offered, from whatever is in
 * the form for the size being edited.
 *
 * Where a sibling already has a figure that the rate disagrees with by more
 * than five times, or where the sizes are so far apart that they are almost
 * certainly quoted in different units, the row carries a warning and cannot be
 * applied.
 */
export function suggestSizePrices(
  fromCode: string,
  from: { purchase: number; transport: number },
  siblings: Sibling[],
): { purchaseRate: number | null; transportRate: number | null; rows: SizeSuggestion[] } | null {
  const size = comparableSize(fromCode);
  if (!size) return null;
  const purchaseRate = from.purchase > 0 ? from.purchase / size : null;
  const transportRate = from.transport > 0 ? from.transport / size : null;
  if (purchaseRate == null && transportRate == null) return null;

  const at = (rate: number | null, theirs: number): number | null =>
    rate == null ? null : Math.round(rate * theirs * 100) / 100;

  const rows: SizeSuggestion[] = [];
  for (const s of siblings) {
    const theirs = comparableSize(s.sku);
    if (!theirs) continue;
    const ratio = theirs / size;

    const p = at(purchaseRate, theirs);
    const t = at(transportRate, theirs);

    let warning: string | null = null;
    if (ratio > 50 || ratio < 0.02) {
      warning = "sizes look like different units";
    } else {
      const off = (suggested: number | null, current: number | null) =>
        suggested != null && current != null && current > 0
          ? suggested / current > 5 || suggested / current < 0.2
          : false;
      if (off(p, s.purchase)) warning = "far from the purchase cost already saved";
      else if (off(t, s.transport)) warning = "far from the transport already saved";
    }

    rows.push({
      sku: s.sku, size: sizeFromCode(s.sku) ?? theirs,
      purchase: p == null ? null : { current: s.purchase, suggested: p },
      transport: t == null ? null : { current: s.transport, suggested: t },
      warning,
    });
  }
  rows.sort((a, b) => a.size - b.size);
  return rows.length ? { purchaseRate, transportRate, rows } : null;
}
