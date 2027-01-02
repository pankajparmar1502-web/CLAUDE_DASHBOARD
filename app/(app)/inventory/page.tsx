import { requireStaff } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { readAll, readOrderFacts, readActiveState } from "@/lib/orders";
import { masterResolver, type Mapping } from "@/lib/sku";
import { computeStock, type Item, type Movement, type Link, type Dispatch, type ReturnEvent } from "@/lib/inventory";
import { dispatchDateFromPath, istToday } from "@/lib/ist";
import { InventoryView, type StockRow } from "./inventory-view";

export const dynamic = "force-dynamic";

export default async function InventoryPage() {
  await requireStaff();
  const supabase = await createClient();

  const [items, movements, links, mappings, masters, active] = await Promise.all([
    readAll<Item>((a, b) =>
      supabase.from("inventory_items").select("id,name,unit,bag_size,low_stock,tracking_from").order("name").range(a, b)),
    readAll<Movement & { id: string; note: string | null }>((a, b) =>
      supabase.from("inventory_movements").select("id,item_id,movement_date,qty,kind,note")
        .order("movement_date", { ascending: false }).range(a, b)),
    readAll<Link>((a, b) =>
      supabase.from("inventory_sku_links").select("sku,item_id,qty_per_unit").order("sku").order("item_id").range(a, b)),
    readAll<Mapping>((a, b) => supabase.from("sku_mappings").select("raw_sku,master_code").order("raw_sku").range(a, b)),
    readAll<{ code: string }>((a, b) => supabase.from("master_skus").select("code").order("code").range(a, b)),
    readActiveState(),
  ]);

  /*
   * What a unit of each item cost to put on the shelf: the purchase price plus
   * the transport to get it here, with GST on top, since that is what was paid
   * out. A SKU's price is for the pack it sells, so it is divided by how much
   * of the item that pack holds. Where an item feeds several SKUs their rates
   * are averaged, and a SKU with no price recorded is left out rather than
   * counted as free.
   */
  const pricing = await readAll<{
    sku: string; purchase_cost: number | null; transport_cost: number | null;
    gst_percent: number | null; purchase_rate_per_kg: number | null;
  }>((a, b) => supabase.from("sku_pricing")
    .select("sku,purchase_cost,transport_cost,gst_percent,purchase_rate_per_kg").order("sku").range(a, b));

  // Seed and other loose goods are bought by weight and sold in packets, so
  // their own per-kg rate is the honest figure — dividing a packet's price by
  // a fraction of a kilo only magnifies whatever that packet price got wrong.
  const unitOf = new Map(items.map((i) => [i.id, i.unit]));

  const priceOf = new Map(pricing.map((p) => [p.sku, p]));
  const perUnit = new Map<string, { rate: number; priced: number }>();
  for (const l of links) {
    const p = priceOf.get(l.sku);
    const per = Number(l.qty_per_unit);
    const buy = Number(p?.purchase_cost ?? 0);
    const byWeight = unitOf.get(l.item_id) === "kg" ? Number(p?.purchase_rate_per_kg ?? 0) : 0;
    if (!p || (byWeight <= 0 && (!per || buy <= 0))) continue;
    const landed = byWeight > 0
      ? byWeight * (1 + Number(p.gst_percent ?? 0) / 100)
      : (buy + Number(p.transport_cost ?? 0)) * (1 + Number(p.gst_percent ?? 0) / 100) / per;
    const seen = perUnit.get(l.item_id) ?? { rate: 0, priced: 0 };
    perUnit.set(l.item_id, { rate: seen.rate + landed, priced: seen.priced + 1 });
  }

  // Stock needs the whole dispatch history, not a date range — walked by key,
  // because paging 26,885 rows by offset is a full scan for every page, and
  // read down to the four columns a dispatch actually needs: the rest of the
  // row is mostly the raw text its label was read from, 64 MB of it across the
  // table, and dragging that here was timing the page out.
  const orders = await readOrderFacts();
  const toMaster = masterResolver(mappings, masters.map((m) => m.code));

  const dispatches: Dispatch[] = [];
  for (const o of orders) {
    if (active.excluded.has(o.id)) continue;          // a cancelled order never consumes stock
    const day = dispatchDateFromPath(o.drive_path);
    if (!day) continue;
    dispatches.push({ master: toMaster(o.sku), day, qty: Number(o.quantity ?? 0) });
  }

  const byId = new Map(orders.map((o) => [o.id, o]));
  const returns: ReturnEvent[] = active.returns.map((r) => {
    const o = byId.get(r.order_id);
    const condition = (r.condition ?? "").toLowerCase();
    return {
      master: toMaster(o?.sku),
      day: r.returned_at?.slice(0, 10) ?? "",
      qty: Number(o?.quantity ?? 0),
      /*
       * Only an intact parcel goes back on the shelf. A damaged one, one
       * short of its parts and one holding the wrong product all need work
       * before they can be sold again, so counting them as stock would have
       * the shop promising goods it cannot pack.
       */
      resellable: !["damage", "missing", "wrong"].some((w) => condition.includes(w)),
    };
  });

  const stock = computeStock(items, movements, links, dispatches, returns);
  const rows: StockRow[] = stock.map((s) => ({
    id: s.item.id, name: s.item.name, unit: s.item.unit,
    trackingFrom: s.item.tracking_from, lowStock: Number(s.item.low_stock),
    added: s.added, adjusted: s.adjusted, damaged: s.damaged,
    dispatched: s.dispatched, returned: s.returned,
    current: s.current, bags: s.bags, linkedSkus: s.linkedSkus,
    unitValue: perUnit.has(s.item.id)
      ? perUnit.get(s.item.id)!.rate / perUnit.get(s.item.id)!.priced : null,
    // The movements behind the total, newest first — the only way to see that
    // a figure is wrong because something was entered twice.
    history: movements
      .filter((m) => m.item_id === s.item.id)
      .map((m) => ({ id: m.id, date: m.movement_date, qty: Number(m.qty), kind: m.kind, note: m.note }))
      .sort((a, b) => b.date.localeCompare(a.date)),
  }));

  return <InventoryView rows={rows} masterCodes={masters.map((m) => m.code)} today={istToday()} />;
}
