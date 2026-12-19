import { NextResponse } from "next/server";
import { getStaff } from "@/lib/auth";
import { db } from "@/lib/db-facade";
import { payload } from "@/lib/rows";
import type { CatalogRow } from "@/lib/meesho-catalog-csv";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

const FIRMS = ["Baghban Mart", "Krishivanta", "Vanyora", "Vrikshaaa"];

type Body = { firm?: string; rows?: CatalogRow[] };

/**
 * One batch of a Meesho catalog export.
 *
 * A status or a category set by hand in this app is left alone: those were
 * corrections to what the export said, and an import that overwrote them would
 * undo the same work every time it ran. Everything else is refreshed, so a
 * catalog blocked since the last export shows as blocked.
 */
export async function POST(request: Request) {
  const staff = await getStaff();
  if (!staff?.isAdmin) return NextResponse.json({ error: "Admin access required." }, { status: 403 });

  const body = (await request.json().catch(() => null)) as Body | null;
  const firm = body?.firm?.trim();
  const rows = body?.rows ?? [];

  if (!firm || !FIRMS.includes(firm)) {
    return NextResponse.json({ error: "Choose which seller account this export belongs to." }, { status: 400 });
  }
  if (!rows.length) return NextResponse.json({ saved: 0, kept: 0 });

  const admin = db();
  const skus = rows.map((r) => r.sku);

  const { data: existing, error: readError } = await admin
    .from("meesho_catalog_items")
    .select("sku,catalog_status,category,is_manual_status,is_manual_category")
    .eq("firm_name", firm)
    .in("sku", skus);
  if (readError) return NextResponse.json({ error: readError.message }, { status: 500 });

  type Prior = {
    sku: string; catalog_status: string | null; category: string | null;
    is_manual_status: boolean | null; is_manual_category: boolean | null;
  };
  const prior = new Map((existing as Prior[] | null ?? []).map((r) => [r.sku, r]));

  let kept = 0;
  const now = new Date().toISOString();
  const toSave = rows.map((r) => {
    const was = prior.get(r.sku);
    const keepStatus = was?.is_manual_status === true;
    const keepCategory = was?.is_manual_category === true;
    if (keepStatus || keepCategory) kept += 1;
    return {
      firm_name: firm,
      sku: r.sku,
      catalog_id: r.catalog_id,
      catalog_name: r.catalog_name,
      product_id: r.product_id,
      style_id: r.style_id,
      variation: r.variation,
      product_name: r.product_name,
      selling_price: r.selling_price,
      catalog_status: keepStatus ? was?.catalog_status ?? r.catalog_status : r.catalog_status,
      category: keepCategory ? was?.category ?? r.category : r.category,
      is_manual_status: keepStatus,
      is_manual_category: keepCategory,
      system_stock_count: r.system_stock_count,
      your_stock_count: r.your_stock_count,
      stock_quantity_used: r.stock_quantity_used,
      data_source: "CSV/Excel import",
      synced_at: now,
      imported_by: staff.id,
    };
  });

  const { error } = await admin
    .from("meesho_catalog_items")
    .upsert(payload(toSave), { onConflict: "firm_name,sku" });
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  return NextResponse.json({ saved: toSave.length, kept });
}
