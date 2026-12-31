/**
 * Turning an approved purchase into stock and cost.
 *
 * A purchase is the one moment when three things are known at once: what came
 * in, how much of it, and what it cost. Asked then, they take a few seconds.
 * Asked a week later, nobody remembers, and the stock figure quietly stops
 * meaning anything.
 */
import { db } from "./db-facade";
import { comparableSize } from "./product-groups";
import { seedPackKg } from "./seed-packs";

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
/**
 * Seed is weighed out of a sack, so its shelf is kept in kilos and each sold
 * packet takes off its own share. Everything else is counted in whole pieces.
 */
async function seedPack(sku: string): Promise<number | null> {
  const d = db();
  const { data: master } = await d.from("master_skus")
    .select("category").eq("code", sku).maybeSingle<{ category: string }>();
  if (master?.category !== "Seeds") return null;

  const { data: price } = await d.from("sku_pricing")
    .select("purchase_rate_per_kg").eq("sku", sku)
    .maybeSingle<{ purchase_rate_per_kg: number | null }>();
  return seedPackKg(price?.purchase_rate_per_kg);
}

async function itemFor(
  sku: string, members: { code: string }[], openingStock: number | null, day: string,
): Promise<string | null> {
  const d = db();
  const packKg = await seedPack(sku);

  // A group is not itself a linked SKU: its stock hangs off whichever item its
  // sizes already draw on, and that item carries the shop's own name for it
  // ("8\" - POT BLACK"), not the group's code. Looking only under the group's
  // name would build a second item beside the real one and split the count.
  const names = members.length ? members.map((m) => m.code) : [sku];
  const { data: links } = await d.from("inventory_sku_links")
    .select<{ item_id: string }[]>("item_id").in("sku", names);
  if (links?.length) return links[0].item_id;

  // An item may already exist under the SKU's own name without being linked.
  const { data: named } = await d.from("inventory_items")
    .select<Item>("id,name").eq("name", sku).maybeSingle();

  let itemId = named?.id ?? null;
  if (!itemId) {
    const { data: made, error } = await d.from("inventory_items")
      .insert({ name: sku, unit: packKg ? "kg" : "pcs", tracking_from: day })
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
    .upsert({ sku, item_id: itemId, qty_per_unit: packKg ?? 1 }, { onConflict: "sku,item_id" });
  return itemId;
}

/**
 * A line may name a group instead of one SKU.
 *
 * Stock is bought the way it arrives — a bundle of moss sticks, a sack of
 * cocopeat — and only later packed into the sizes that are sold. Holding it
 * at the pack level would mean guessing, at the moment of purchase, how many
 * 2s and how many 10s it will become.
 *
 * So the quantity is in single units, and each size in the group is linked to
 * the same stock with how many units it takes.
 */
async function membersOf(group: string): Promise<{ code: string; size: number }[]> {
  const { data } = await db().from("master_skus")
    .select<{ code: string }[]>("code").eq("product_group", group);
  return (data ?? []).map((m) => ({ code: m.code, size: comparableSize(m.code) ?? 1 }));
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
    const members = await membersOf(line.sku);
    const isGroup = members.length > 0;

    const { data: had } = await d.from("inventory_sku_links")
      .select<{ item_id: string }[]>("item_id")
      .in("sku", isGroup ? members.map((m) => m.code) : [line.sku]);
    const isNew = !had?.length;

    const itemId = await itemFor(line.sku, members, line.opening_stock, day);
    if (itemId) {
      await d.from("inventory_movements").insert({
        item_id: itemId, movement_date: day, qty: Number(line.qty),
        kind: "purchase", note: `Purchase · ${line.sku}`,
      });
      stocked += 1;
      if (isNew) started.push(line.sku);

      // Every size in the group draws on the same stock, each taking as many
      // units as its own pack holds.
      for (const m of members) {
        await d.from("inventory_sku_links")
          .upsert({ sku: m.code, item_id: itemId, qty_per_unit: m.size }, { onConflict: "sku,item_id" });
      }
    }

    // The rate is only written when it was given: a blank box means "unchanged",
    // not "zero", and zeroing a cost silently would break every price built
    // on it.
    //
    // For a group the rate is per single unit, so each size costs what its
    // own pack holds — the figure nobody wants to work out five times by hand.
    const targets = isGroup ? members : [{ code: line.sku, size: 1 }];
    for (const t of targets) {
      const patch: Record<string, number> = {};
      if (line.purchase_price != null) patch.purchase_cost = Number(line.purchase_price) * t.size;
      if (line.transport != null) patch.transport_cost = Number(line.transport) * t.size;
      if (!Object.keys(patch).length) continue;
      await d.from("sku_pricing").upsert({ sku: t.code, ...patch }, { onConflict: "sku" });
      priced += 1;
    }
  }

  return { stocked, priced, started };
}
