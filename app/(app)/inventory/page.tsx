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
      resellable: !condition.includes("damage"),
    };
  });

  const stock = computeStock(items, movements, links, dispatches, returns);
  const rows: StockRow[] = stock.map((s) => ({
    id: s.item.id, name: s.item.name, unit: s.item.unit,
    trackingFrom: s.item.tracking_from, lowStock: Number(s.item.low_stock),
    added: s.added, adjusted: s.adjusted, damaged: s.damaged,
    dispatched: s.dispatched, returned: s.returned,
    current: s.current, bags: s.bags, linkedSkus: s.linkedSkus,
    // The movements behind the total, newest first — the only way to see that
    // a figure is wrong because something was entered twice.
    history: movements
      .filter((m) => m.item_id === s.item.id)
      .map((m) => ({ id: m.id, date: m.movement_date, qty: Number(m.qty), kind: m.kind, note: m.note }))
      .sort((a, b) => b.date.localeCompare(a.date)),
  }));

  return <InventoryView rows={rows} masterCodes={masters.map((m) => m.code)} today={istToday()} />;
}
