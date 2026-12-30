import { requireStaff } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { readOrdersForReport, readActiveState, readParcelLabelsInRange, readAll, readOrdersByIds, readReturnsInRange } from "@/lib/orders";
import { parcelAwbMap, expandParcels, normAwb } from "@/lib/parcels";
import { masterResolver, type Mapping } from "@/lib/sku";
import { resolveRange, type RangeKey, dispatchDateFromPath, istDate, prettyDateTime } from "@/lib/ist";
import type { AppSettingsRow } from "@/lib/rows";
import { ReportsView, type ReportRow, type ReturnRow, type ShopSaleRow } from "./reports-view";

export const dynamic = "force-dynamic";

type Search = { range?: string; from?: string; to?: string; tab?: string; q?: string; risk?: string };

export default async function ReportsPage({ searchParams }: { searchParams: Promise<Search> }) {
  await requireStaff();
  const sp = await searchParams;
  const rangeKey = (sp.range as RangeKey) || "today";
  const { from, to } = resolveRange(rangeKey, sp.from, sp.to);

  const supabase = await createClient();
  // The orders come first so that the exclusions and returns can be fetched
  // for those orders alone rather than for the whole history.
  const orders = await readOrdersForReport(from, to);

  const [active, labels, settings, mappings, masters, shopSalesRaw] = await Promise.all([
    readActiveState(orders.map((o) => o.id)),
    readParcelLabelsInRange(from, to),
    supabase.from("app_settings").select("*").eq("id", 1).maybeSingle(),
    readAll<Mapping>((a, b) => supabase.from("sku_mappings").select("raw_sku,master_code,flipkart_mapping").order("raw_sku").range(a, b)),
    readAll<{ code: string; category: string | null }>((a, b) =>
      supabase.from("master_skus").select("code,category").order("code").range(a, b)),
    readAll<ShopSaleRow>((a, b) =>
      supabase.from("shop_sales").select("id,sale_date,sku,category,qty,amount,customer_name,note")
        .gte("sale_date", from).lte("sale_date", to)
        .order("sale_date", { ascending: false }).order("id", { ascending: false }).range(a, b)),
  ]);

  const config = settings.data as AppSettingsRow | null;
  const toMaster = masterResolver(mappings, masters.map((m) => m.code));
  // The category belongs to the Master SKU, so a listing inherits it rather
  // than carrying one of its own.
  const categoryOf = new Map(masters.map((m) => [m.code, (m.category ?? "").trim()]));
  const awbs = parcelAwbMap(labels.map((l) => ({ order_number: l.order_number, awb: l.awb })));

  const excluded = active.excluded;
  const returnedIds = active.returnedOrderIds;

  // One parcel per tracking number: an order sent as two parcels is two dispatches.
  const live = orders.filter((o) => !excluded.has(o.id) && !returnedIds.has(o.id));
  const parcels = expandParcels(live, awbs, active.returns);

  const row = (o: (typeof orders)[number], awb: string | null): ReportRow => ({
    id: o.id,
    dispatch_date: dispatchDateFromPath(o.drive_path) ?? "",
    order_date: istDate(o.order_date) ?? "",
    platform: o.marketplace ?? "",
    firm: o.firm ?? "",
    order_number: o.order_number,
    customer: o.customer_name ?? "",
    address: o.address_raw ?? "",
    city: o.city ?? "",
    state: o.state ?? "",
    pincode: o.pincode ?? "",
    sku: o.sku ?? "",
    master: toMaster(o.sku) ?? "",
    category: categoryOf.get(toMaster(o.sku) ?? "") || "Uncategorized",
    size: o.size ?? "",
    color: o.color ?? "",
    hsn: o.hsn ?? "",
    qty: Number(o.quantity ?? 0),
    taxable: Number(o.taxable_value ?? 0),
    tax: Number(o.tax_amount ?? 0),
    amount: Number(o.amount ?? 0),
    payment: o.payment ?? "",
    awb: awb ?? o.awb ?? "",
    courier: o.courier ?? "",
    risk: o.risk_level ?? "GREEN",
    parcels: awbs.get(normAwb(o.order_number))?.size ?? 1,
    gstin: o.seller_gstin ?? "",
    source: o.drive_path ?? "",
    page: o.page_number ?? 0,
  });

  const rows = parcels.map((p) => row(p, p.parcel_awb));

  // Cancellations keep their order row; they are filtered out of totals, never deleted.
  // Newest first here too: a cancellation just marked belongs at the top.
  const cancelled = orders.filter((o) => excluded.has(o.id)).map((o) => row(o, o.awb))
    .sort((a, b) => (b.dispatch_date ?? "").localeCompare(a.dispatch_date ?? "")
      || b.order_number.localeCompare(a.order_number));

  const byId = new Map(orders.map((o) => [o.id, o]));

  // Read on their own dates, not through the orders of this range: the two
  // almost never fall in the same week.
  const returnsInRange = await readReturnsInRange(from, to);

  // A parcel received back this week was very often dispatched before the range
  // being looked at, so its order is not in `orders`. Those orders are fetched
  // by id, otherwise the row would show a tracking number and nothing else.
  const missingIds = returnsInRange.map((r) => r.order_id).filter((id) => id && !byId.has(id));
  for (const o of await readOrdersByIds(missingIds)) byId.set(o.id, o);

  const returns: ReturnRow[] = returnsInRange
    .map((r) => {
      const o = byId.get(r.order_id);
      return {
        id: `${r.order_id}:${r.awb ?? ""}`,
        orderId: r.order_id,
        received: r.returned_at?.slice(0, 10) ?? "",
        order_number: o?.order_number ?? "",
        awb: r.awb ?? "",
        type: r.return_type,
        condition: r.condition ?? "",
        platform: o?.marketplace ?? "",
        firm: o?.firm ?? "",
        sku: o?.sku ?? "",
        customer: o?.customer_name ?? "",
        amount: Number(o?.amount ?? 0),
      };
    })
    // Newest first: what was just marked is what the person wants to see,
    // and it was going to the bottom of a list hundreds of rows long.
    .sort((a, b) => b.received.localeCompare(a.received)
      || b.order_number.localeCompare(a.order_number));

  return (
    <ReportsView
      rangeKey={rangeKey}
      from={from}
      to={to}
      initialTab={sp.tab ?? "orders"}
      initialQuery={sp.q ?? ""}
      initialRisk={sp.risk ?? ""}
      rows={rows}
      cancelled={cancelled}
      returns={returns}
      shopSales={shopSalesRaw}
      skuOptions={masters.map((m) => ({ code: m.code, category: (m.category ?? "").trim() || "Uncategorized" }))}
      driveRoot={config?.drive_root_folder ?? "ORDER DATA"}
      lastSync={config?.drive_last_sync_at ? prettyDateTime(config.drive_last_sync_at) : null}
    />
  );
}
