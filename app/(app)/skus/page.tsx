import { requireStaff } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { readAll } from "@/lib/orders";
import { masterResolver, normSku, type Mapping } from "@/lib/sku";
import { LISTING_FIRMS, SHARED_PHOTO_FOLDER } from "@/lib/firms";
import { listingGaps, type ListingContent } from "@/lib/listing-kit";
import { parcelFor } from "@/lib/parcel";
import type { Material, RecipeItem } from "@/lib/packaging";
import { resolveRange, type RangeKey } from "@/lib/ist";
import { SkusView, type MasterRow, type MergedRow } from "./skus-view";

export const dynamic = "force-dynamic";

type Search = { range?: string; from?: string; to?: string; tab?: string };

export default async function SkusPage({ searchParams }: { searchParams: Promise<Search> }) {
  await requireStaff();
  const sp = await searchParams;
  const rangeKey = (sp.range as RangeKey) || "month";
  const { from, to } = resolveRange(rangeKey, sp.from, sp.to);

  const supabase = await createClient();
  const [masters, mappings, listings, images, recipes, materials, pricing, flipkartListed, dispatches] = await Promise.all([
    readAll<{ code: string; category: string; shop_only: boolean; product_group: string | null }>((a, b) =>
      supabase.from("master_skus").select("code,category,shop_only,product_group").order("code").range(a, b)),
    readAll<Mapping>((a, b) =>
      supabase.from("sku_mappings").select("raw_sku,master_code,flipkart_mapping").order("raw_sku").range(a, b)),
    readAll<ListingContent>((a, b) =>
      supabase.from("sku_listings").select("sku,product_title,description,keywords,length_cm,width_cm,height_cm,weight_g").order("sku").range(a, b)),
    readAll<{ sku: string; firm: string; status: string }>((a, b) =>
      supabase.from("listing_images").select("sku,firm,status").eq("status", "active").order("drive_file_id").range(a, b)),
    readAll<{ sku: string; items: unknown }>((a, b) =>
      supabase.from("packaging_recipes").select("sku,items").order("sku").range(a, b)),
    readAll<Material>((a, b) => supabase.from("packaging_materials").select(
      "id,kind,size,rate,pricing_mode,purchase_price,pieces_per_kg,roll_width_cm,roll_length_m,bag_size",
    ).order("id").range(a, b)),
    readAll<{ sku: string; purchase_cost: number; margin_percent: number }>((a, b) =>
      supabase.from("sku_pricing").select("sku,purchase_cost,margin_percent").order("sku").range(a, b)),
    readAll<{ firm: string; sku: string; mapping: boolean }>((a, b) =>
      supabase.from("flipkart_listing_skus").select("firm,sku,mapping").order("firm").order("sku").range(a, b)),
    // Counted in the database, not here. This page wants a few hundred totals
    // and used to read thirty thousand order rows to add them up, which is the
    // single heaviest thing any screen did.
    // The generated types do not carry this function's arguments, so the call
    // is typed here rather than left as never.
    (supabase.rpc as unknown as (
      fn: string, args: { from_date: string; to_date: string },
    ) => Promise<{ data: unknown }>)("sku_dispatch_counts", { from_date: from, to_date: to }),
  ]);

  const toMaster = masterResolver(mappings, masters.map((m) => m.code));

  // The Flipkart listing sheet: one row per firm, so a SKU can be on Flipkart's
  // own mapping for one firm and on our own listing for another. "Mapping" wins,
  // because a single mapped firm is what makes the mapping margin apply.
  type Listed = { sku: string; firms: string[]; mapping: boolean };
  const flipkart = new Map<string, Listed>();
  for (const f of flipkartListed) {
    const key = normSku(f.sku);
    if (!key) continue;
    const e = flipkart.get(key) ?? { sku: f.sku, firms: [], mapping: false };
    if (!e.firms.includes(f.firm)) e.firms.push(f.firm);
    if (f.mapping) e.mapping = true;
    flipkart.set(key, e);
  }
  const flipkartFlag = (sku: string): "mapping" | "own" | "" => {
    const e = flipkart.get(normSku(sku));
    return e ? (e.mapping ? "mapping" : "own") : "";
  };
  const listingBySku = new Map(listings.map((l) => [l.sku, l]));

  // A SKU is not short of a shipping size when its packaging recipe already
  // gives one for either marketplace; the size is read off the recipe rather
  // than typed in per listing.
  const sized = new Set(
    recipes.flatMap((r) => {
      const items = Array.isArray(r.items) ? (r.items as RecipeItem[]) : [];
      const has = parcelFor(items, materials, "meesho") ?? parcelFor(items, materials, "flipkart");
      return has ? [r.sku] : [];
    }),
  );
  const pricedSkus = new Set(pricing.map((p) => p.sku));

  const photoCount = new Map<string, number>();
  for (const img of images) photoCount.set(img.sku, (photoCount.get(img.sku) ?? 0) + 1);

  /**
   * Which seller accounts hold a photo of each SKU.
   *
   * The accounts are the ones the business lists under, not the folders that
   * happen to exist in Drive: an account nobody has uploaded for yet would
   * otherwise be skipped, and the SKU called complete while that account had
   * nothing to list with.
   *
   * Photos filed under COMMON are shared, so they count for every account.
   */
  /**
   * Which accounts have a photo of their own for this SKU.
   *
   * A picture in the shared folder is one anybody may use; it is not a listing
   * in anybody's catalogue. Each account still has to carry its own main
   * image, so a shared shot does not stand in for one — counting it did, and
   * a SKU showed as ready while two accounts had nothing at all.
   */
  const photoFirms = new Map<string, Set<string>>();
  for (const img of images) {
    if (!img.firm || img.firm === SHARED_PHOTO_FOLDER) continue;
    const set = photoFirms.get(img.sku) ?? new Set<string>();
    set.add(img.firm);
    photoFirms.set(img.sku, set);
  }

  const missingPhotoAccounts = (sku: string) => {
    const have = photoFirms.get(sku) ?? new Set<string>();
    return LISTING_FIRMS.filter((f) => !have.has(f.folder)).map((f) => f.name);
  };

  // Orders per Master SKU over the chosen range. Cancellations and returns are
  // already out, and the raw SKU is mapped to its master here because those
  // rules live in the app.
  const counts = (dispatches.data ?? []) as
    { sku: string; orders: number; units: number; platforms: string[] | null }[];
  const orderCount = new Map<string, number>();
  const unitCount = new Map<string, number>();
  for (const row of counts) {
    const master = toMaster(row.sku);
    if (!master) continue;
    orderCount.set(master, (orderCount.get(master) ?? 0) + Number(row.orders));
    unitCount.set(master, (unitCount.get(master) ?? 0) + Number(row.units));
  }

  const mergedByMaster = new Map<string, Mapping[]>();
  for (const m of mappings) {
    const list = mergedByMaster.get(m.master_code) ?? [];
    list.push(m);
    mergedByMaster.set(m.master_code, list);
  }

  const masterRows: MasterRow[] = masters.map((m) => ({
    code: m.code,
    category: m.category,
    shopOnly: m.shop_only,
    product: m.product_group,
    orders: orderCount.get(m.code) ?? 0,
    units: unitCount.get(m.code) ?? 0,
    merged: (mergedByMaster.get(m.code) ?? []).length,
    photos: photoCount.get(m.code) ?? 0,
    priced: pricedSkus.has(m.code),
    gaps: listingGaps(listingBySku.get(m.code), photoCount.get(m.code) ?? 0, sized.has(m.code), missingPhotoAccounts(m.code)),
    flipkart: flipkartFlag(m.code),
  }));

  const mergedRows: MergedRow[] = mappings
    .map((m) => ({
      raw: m.raw_sku,
      master: m.master_code,
      flipkartMapping: !!m.flipkart_mapping || flipkartFlag(m.raw_sku) === "mapping",
      category: masters.find((x) => x.code === m.master_code)?.category ?? "",
    }))
    .sort((a, b) => a.master.localeCompare(b.master) || a.raw.localeCompare(b.raw));

  // A dispatched SKU with no Master SKU and no mapping still needs merging.
  const known = new Set<string>([...masters.map((m) => normSku(m.code)), ...mappings.map((m) => normSku(m.raw_sku))]);
  const unmatchedMap = new Map<string, { sku: string; orders: number; platforms: Set<string>; listed: string[] }>();
  const blank = (sku: string) => ({ sku, orders: 0, platforms: new Set<string>(), listed: [] as string[] });
  for (const row of counts) {
    const key = normSku(row.sku);
    if (!key || known.has(key)) continue;
    const e = unmatchedMap.get(key) ?? blank(row.sku ?? "");
    e.orders += Number(row.orders);
    for (const p of row.platforms ?? []) e.platforms.add(p);
    unmatchedMap.set(key, e);
  }
  // A SKU listed on Flipkart still needs merging even if it has never been
  // dispatched, so it belongs here too rather than staying invisible.
  for (const [key, l] of flipkart) {
    if (known.has(key)) continue;
    const e = unmatchedMap.get(key) ?? blank(l.sku);
    e.listed = l.firms;
    unmatchedMap.set(key, e);
  }
  const unmatched = [...unmatchedMap.values()]
    .map((u) => ({
      sku: u.sku,
      orders: u.orders,
      platforms: [...u.platforms].join(", "),
      listedOn: u.listed.join(", "),
      flipkart: flipkartFlag(u.sku),
    }))
    .sort((a, b) => b.orders - a.orders || a.sku.localeCompare(b.sku));

  return (
    <SkusView
      rangeKey={rangeKey} from={from} to={to}
      initialTab={sp.tab ?? "masters"}
      masters={masterRows}
      merged={mergedRows}
      unmatched={unmatched}
      masterCodes={masters.map((m) => m.code)}
    />
  );
}
