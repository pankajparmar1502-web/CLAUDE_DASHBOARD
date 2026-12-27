/**
 * Turning an approved purchase into stock and cost.
 *
 * A purchase is the one moment when three things are known at once: what came
 * in, how much of it, and what it cost. Asked then, they take a few seconds.
 * Asked a week later, nobody remembers, and the stock figure quietly stops
 * meaning anything.
 */
import { db } from "./db-facade";

export type PurchaseLine = {
  sku: string;
  qty: number;
  purchase_price: number | null;
  transport: number | null;
  /** Only when this SKU has never been tracked before. */
  opening_stock: number | null;
};

type Item = { id: string; name: string };

/**
 * The stock item a SKU counts against, creating one the first time.
 *
 * Several SKUs can share an item — a size that comes out of the same sack —
 * so an existing link is always preferred to a new item.
 */
async function itemFor(sku: string, openingStock: number | null, day: string): Promise<string | null> {
  const d = db();

  const { data: link } = await d.from("inventory_sku_links")
    .select<{ item_id: string }>("item_id").eq("sku", sku).maybeSingle();
  if (link?.item_id) return link.item_id;

  // An item may already exist under the SKU's own name without being linked.
  const { data: named } = await d.from("inventory_items")
    .select<Item>("id,name").eq("name", sku).maybeSingle();

  let itemId = named?.id ?? null;
  if (!itemId) {
    const { data: made, error } = await d.from("inventory_items")
      .insert({ name: sku, unit: "pcs", tracking_from: day })
      .select("id").maybeSingle<{ id: string }>();
    if (error || !made) return null;
    itemId = made.id;

    // What was on the shelf before counting started. Recorded as its own
    // movement so the first purchase does not have to carry it, and the
    // opening figure stays visible instead of being folded into a total.
    if (openingStock && openingStock > 0) {
      await d.from("inventory_movements").insert({
        item_id: itemId, movement_date: day, qty: openingStock,
        kind: "adjust", note: "Opening stock when tracking began",
      });
    }
  }

  await d.from("inventory_sku_links")
    .upsert({ sku, item_id: itemId, qty_per_unit: 1 }, { onConflict: "sku,item_id" });
  return itemId;
}

/**
 * Apply every line of a purchase: stock in, and the rate it came in at.
 *
 * Returns what was done, so the screen can say it rather than claim it.
 */
export async function applyPurchase(expenseId: string, day: string): Promise<{
  stocked: number; priced: number; started: string[];
}> {
  const d = db();
  const { data: lines } = await d.from("purchase_lines")
    .select<PurchaseLine[]>("sku,qty,purchase_price,transport,opening_stock")
    .eq("expense_id", expenseId);

  let stocked = 0, priced = 0;
  const started: string[] = [];

  for (const line of lines ?? []) {
    const { data: had } = await d.from("inventory_sku_links")
      .select<{ item_id: string }>("item_id").eq("sku", line.sku).maybeSingle();
    const isNew = !had?.item_id;

    const itemId = await itemFor(line.sku, line.opening_stock, day);
    if (itemId) {
      await d.from("inventory_movements").insert({
        item_id: itemId, movement_date: day, qty: Number(line.qty),
        kind: "purchase", note: `Purchase · ${line.sku}`,
      });
      stocked += 1;
      if (isNew) started.push(line.sku);
    }

    // The rate is only written when it was given: a blank box means "unchanged",
    // not "zero", and zeroing a cost silently would break every price built
    // on it.
    const patch: Record<string, number> = {};
    if (line.purchase_price != null) patch.purchase_cost = Number(line.purchase_price);
    if (line.transport != null) patch.transport_cost = Number(line.transport);
    if (Object.keys(patch).length) {
      await d.from("sku_pricing").upsert({ sku: line.sku, ...patch }, { onConflict: "sku" });
      priced += 1;
    }
  }

  return { stocked, priced, started };
}
