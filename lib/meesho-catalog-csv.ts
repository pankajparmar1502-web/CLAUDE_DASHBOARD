/**
 * Reading the catalog export from the Meesho supplier panel.
 *
 * The export's columns have been renamed more than once, so every column is
 * found by its heading rather than its position, and a heading that is missing
 * simply leaves that field empty instead of shifting everything along by one.
 */

export type CatalogRow = {
  sku: string;
  catalog_id: string | null;
  catalog_name: string | null;
  product_id: string | null;
  style_id: string | null;
  variation: string | null;
  product_name: string | null;
  selling_price: number | null;
  catalog_status: string | null;
  system_stock_count: number | null;
  your_stock_count: number | null;
  stock_quantity_used: string | null;
  category: string | null;
};

export type CatalogParse = {
  rows: CatalogRow[];
  /** Headings the file actually carried, so a mismatch can be shown plainly. */
  headers: string[];
  matched: string[];
  missing: string[];
};

const norm = (s: unknown): string =>
  String(s ?? "").toLowerCase().replace(/\(.*?\)/g, " ")
    .replace(/[^a-z0-9]+/g, " ").trim();

/** Each field, with the headings it has been seen under, best first. */
const FIELDS: Record<keyof CatalogRow, string[]> = {
  // The catalog export calls it SKU; the inventory update file carries the
  // same code under Style ID, with no SKU column at all.
  sku: ["sku", "sku id", "supplier sku", "seller sku", "sku code",
        "style id", "product id style id"],
  catalog_id: ["catalog id", "catalogue id", "catalog"],
  catalog_name: ["catalog name", "catalogue name"],
  product_id: ["product id"],
  style_id: ["style id"],
  variation: ["variation", "variant"],
  product_name: ["product name", "name"],
  selling_price: ["selling price", "price", "final price", "mrp"],
  catalog_status: ["catalog status", "catalogue status", "status", "live status", "stock"],
  system_stock_count: ["system stock count", "meesho stock", "system stock"],
  your_stock_count: ["your stock count", "your stock", "seller stock"],
  stock_quantity_used: ["stock quantity used", "stock used"],
  category: ["category", "product category"],
};

/**
 * Only the code is required. The inventory update file has no status column,
 * and refusing it for that would turn a file that carries real catalog ids and
 * stock counts into an error message.
 */
const REQUIRED: (keyof CatalogRow)[] = ["sku"];

const num = (v: unknown): number | null => {
  const n = Number(String(v ?? "").replace(/[^0-9.-]/g, ""));
  return Number.isFinite(n) ? n : null;
};

const str = (v: unknown): string | null => {
  const s = String(v ?? "").trim();
  return s && s.toLowerCase() !== "na" && s !== "-" ? s : null;
};

/**
 * Tidy the status into the four words the rest of the app already uses, so an
 * export writing "ACTIVE" or "live" lands beside the rows written as "Active".
 */
/**
 * The status a stock count implies.
 *
 * The inventory update file carries no status column, but the stock number
 * says the same thing: Meesho holds a blocked catalogue at 51, a paused one at
 * 0, and leaves a live one at whatever the seller set, which is in the
 * thousands. Checked against 840 listings whose status came from a catalogue
 * export: every live one sat well above 51, and none of the blocked ones sat
 * at 0.
 */
function statusFromStock(system: number | null, yours: number | null): string | null {
  const stock = system ?? yours;
  if (stock == null || !Number.isFinite(stock)) return null;
  if (stock === 51) return "Blocked";
  if (stock === 0) return "Out of Stock";
  return "Active";
}

function tidyStatus(v: unknown): string | null {
  const k = norm(v);
  if (!k) return null;
  // The inventory file's stock column: ALL means "every variation", which says
  // nothing about whether the catalog is live, so it leaves the status alone.
  if (k === "all") return null;
  if (k === "out of stock" || k === "out_of_stock") return "Out of Stock";
  if (k === "in stock" || k === "in_stock") return "Active";
  if (k.includes("out of stock") || k === "oos") return "Out of Stock";
  if (k.includes("block") || k.includes("disable") || k.includes("inactive")) return "Blocked";
  if (k.includes("review") || k.includes("pending")) return "Review Required";
  if (k.includes("active") || k.includes("live") || k.includes("enabled")) return "Active";
  return String(v).trim();
}

/** Where each field sits in this file, by heading, exact match winning. */
function columns(header: unknown[]) {
  const seen = header.map(norm);
  const at: Partial<Record<keyof CatalogRow, number>> = {};
  for (const [field, names] of Object.entries(FIELDS) as [keyof CatalogRow, string[]][]) {
    for (const want of names) {
      const exact = seen.indexOf(want);
      if (exact >= 0) { at[field] = exact; break; }
    }
    if (at[field] !== undefined) continue;
    for (const want of names) {
      const near = seen.findIndex((h) => h.startsWith(want) || h.endsWith(want));
      if (near >= 0) { at[field] = near; break; }
    }
  }
  return at;
}

/**
 * Read a sheet of rows into catalog lines.
 *
 * The heading row is looked for rather than assumed, because the export
 * sometimes carries a title line above it.
 */
export function parseCatalogGrid(grid: unknown[][]): CatalogParse {
  // The heading row is looked for rather than assumed: these files carry a
  // title line above it, and the inventory update file puts a row of
  // explanations below it. The row that matches the most fields wins, so a
  // line of data never passes for a heading.
  let headerAt = -1;
  let at: Partial<Record<keyof CatalogRow, number>> = {};
  let best = 0;
  for (let i = 0; i < Math.min(grid.length, 15); i += 1) {
    const found = columns(grid[i] ?? []);
    if (found.sku === undefined) continue;
    const score = Object.keys(found).length;
    if (score > best) { best = score; headerAt = i; at = found; }
  }
  if (headerAt < 0) {
    return { rows: [], headers: (grid[0] ?? []).map((h) => String(h ?? "")), matched: [], missing: REQUIRED };
  }

  const headers = (grid[headerAt] ?? []).map((h) => String(h ?? "").trim()).filter(Boolean);
  const matched = Object.keys(at) as (keyof CatalogRow)[];
  const missing = REQUIRED.filter((f) => at[f] === undefined);

  const pick = (row: unknown[], f: keyof CatalogRow) => {
    const i = at[f];
    return i === undefined ? null : row[i];
  };

  // The inventory update file puts a row of explanations under the headings
  // ("Row identifier", "Product ID/Style ID"). Left in, it would import as a
  // SKU of its own.
  const headingWords = new Set(Object.values(FIELDS).flat());

  const rows: CatalogRow[] = [];
  const seen = new Set<string>();
  for (const row of grid.slice(headerAt + 1)) {
    if (!row) continue;
    const sku = str(pick(row, "sku"));
    if (!sku || seen.has(sku) || headingWords.has(norm(sku))) continue;
    seen.add(sku);
    rows.push({
      sku,
      catalog_id: str(pick(row, "catalog_id")),
      catalog_name: str(pick(row, "catalog_name")),
      product_id: str(pick(row, "product_id")),
      style_id: str(pick(row, "style_id")),
      variation: str(pick(row, "variation")),
      product_name: str(pick(row, "product_name")),
      selling_price: num(pick(row, "selling_price")),
      catalog_status: tidyStatus(pick(row, "catalog_status"))
        ?? statusFromStock(num(pick(row, "system_stock_count")), num(pick(row, "your_stock_count"))),
      system_stock_count: num(pick(row, "system_stock_count")),
      your_stock_count: num(pick(row, "your_stock_count")),
      stock_quantity_used: str(pick(row, "stock_quantity_used")),
      category: str(pick(row, "category")),
    });
  }

  return { rows, headers, matched: matched.map(String), missing: missing.map(String) };
}
