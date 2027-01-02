import { requireStaff } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { readAll } from "@/lib/orders";
import { PageHeader } from "@/components/page-header";
import { Card, CardBody } from "@/components/ui/card";
import { packagingCost, type Material, type RecipeItem } from "@/lib/packaging";
import {
  calculatePricing, categoryMargin, categoryMargins, effectiveInput, defaultHsn,
  type PricingInput,
} from "@/lib/pricing";
import { listingWeight, parcelFor, type Parcel } from "@/lib/parcel";
import { ListingKitView, type ListingRow, type MasterRow, type PlatformFacts } from "./listing-kit-view";

export const dynamic = "force-dynamic";

type MasterSku = { code: string; category: string; shop_only: boolean | null };
type PricingRow = PricingInput & { sku: string };

export default async function ListingKitPage({ searchParams }: { searchParams: Promise<{ sku?: string }> }) {
  await requireStaff();
  const { sku } = await searchParams;
  const supabase = await createClient();

  const [masters, listings, pricingRows, marginRows, materials, recipesRaw] = await Promise.all([
    readAll<MasterSku>((a, b) => supabase.from("master_skus").select("code,category,shop_only").order("code").range(a, b)),
    readAll<ListingRow>((a, b) => supabase.from("sku_listings").select(
      "sku,product_title,description,keywords,weight_g,length_cm,width_cm,height_cm," +
      "meesho_length_cm,meesho_width_cm,meesho_height_cm,flipkart_length_cm,flipkart_width_cm,flipkart_height_cm,meesho_path,flipkart_path,amazon_path",
    ).order("sku").range(a, b)),
    readAll<PricingRow>((a, b) => supabase.from("sku_pricing").select(
      "sku,purchase_cost,gst_percent,hsn_code,fixed_cost,transport_cost,advertisement_percent,margin_percent,purchase_rate_per_kg",
    ).order("sku").range(a, b)),
    readAll<{ category: string; margin_percent: number; mapping_margin_percent: number; shop_margin_percent: number }>((a, b) =>
      supabase.from("category_margins").select("category,margin_percent,mapping_margin_percent,shop_margin_percent").order("category").range(a, b)),
    readAll<Material>((a, b) => supabase.from("packaging_materials").select(
      "id,kind,size,rate,pricing_mode,purchase_price,pieces_per_kg,roll_width_cm,roll_length_m,bag_size",
    ).order("id").range(a, b)),
    readAll<{ sku: string; items: unknown }>((a, b) => supabase.from("packaging_recipes").select("sku,items").order("sku").range(a, b)),
  ]);

  const chosen = sku && masters.some((m) => m.code === sku) ? sku : masters[0]?.code ?? null;

  if (!chosen) {
    return (
      <>
        <PageHeader title="Listing Kit" />
        <Card><CardBody className="text-[13px] text-ink-600">
          There are no Master SKUs yet. Add one on the SKUs screen, then come back here to write its listing.
        </CardBody></Card>
      </>
    );
  }

  const master = masters.find((m) => m.code === chosen)!;
  const listing = listings.find((l) => l.sku === chosen) ?? null;
  const saved = pricingRows.find((p) => p.sku === chosen);
  const items = (() => {
    const row = recipesRaw.find((r) => r.sku === chosen);
    return Array.isArray(row?.items) ? (row.items as RecipeItem[]) : [];
  })();

  const base = saved ? effectiveInput(saved, master.category) : null;
  const rule = categoryMargin(categoryMargins(marginRows), master.category);

  /**
   * Returns feed the price, but the Listing Kit is about what to type into a
   * marketplace form rather than a finance review, so the burden is taken as
   * zero here and the Finance screen remains the place that works it out
   * against real dispatches.
   */
  const noReturns = { dispatches: 0, customerReturns: 0, averageReturnCost: null };

  const factsFor = (platform: "meesho" | "flipkart"): PlatformFacts => {
    const override = platform === "meesho"
      ? { lengthCm: listing?.meesho_length_cm, widthCm: listing?.meesho_width_cm, heightCm: listing?.meesho_height_cm }
      : { lengthCm: listing?.flipkart_length_cm, widthCm: listing?.flipkart_width_cm, heightCm: listing?.flipkart_height_cm };

    const fallback = { lengthCm: listing?.length_cm, widthCm: listing?.width_cm, heightCm: listing?.height_cm };
    const parcel: Parcel | null =
      parcelFor(items, materials, platform, override) ?? parcelFor(items, materials, platform, fallback);

    const packaging = items.length ? packagingCost(items, materials, platform) : null;
    const price = base ? calculatePricing(base, packaging, noReturns).sellingPrice : null;

    return {
      price,
      parcel: parcel ? { ...parcel } : null,
      weight: parcel ? listingWeight(parcel, listing?.weight_g ?? null) : null,
    };
  };

  const catPaths = await supabase.from("category_paths")
    .select("category,marketplace,path");

  return (
    <>
      <PageHeader title="Listing Kit" />
      <ListingKitView
        masters={masters.map((m) => ({ code: m.code, category: m.category, shopOnly: !!m.shop_only }))}
        sku={chosen}
        listing={listing}
        categoryPaths={(catPaths.data ?? []) as { category: string; marketplace: string; path: string }[]}
        hsn={base?.hsn_code || defaultHsn(master.category)}
        gstPercent={base?.gst_percent ?? null}
        priced={!!saved}
        marginPercent={base?.margin_percent ?? rule.margin}
        meesho={factsFor("meesho")}
        flipkart={factsFor("flipkart")}
      />
    </>
  );
}

export type { MasterRow };
