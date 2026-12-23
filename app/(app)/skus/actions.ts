"use server";
import { revalidatePath } from "next/cache";
import { requireStaff } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { payload } from "@/lib/rows";
import { normSku } from "@/lib/sku";

const CATEGORIES = ["Seeds", "Plants", "Chemicals", "Tools", "Media", "Irrigation", "Misc"] as const;

export async function setShopOnly(code: string, value: boolean): Promise<{ ok: boolean; message: string }> {
  await requireStaff();
  const supabase = await createClient();
  const { error } = await supabase.from("master_skus").update(payload({ shop_only: value })).eq("code", code);
  if (error) return { ok: false, message: error.message };
  revalidatePath("/skus");
  return { ok: true, message: value ? "Hidden from e-commerce pending lists." : "Back in e-commerce lists." };
}

/**
 * Which product a SKU is a size of.
 *
 * Sizes of one product were grouped by this field alone, and nothing on any
 * screen could set it: a SKU left out of its group could only be joined to it
 * by editing the database by hand.
 */
export async function setProductGroup(code: string, value: string): Promise<{ ok: boolean; message: string }> {
  await requireStaff();
  const group = value.trim();
  const supabase = await createClient();
  const { error } = await supabase.from("master_skus")
    .update(payload({ product_group: group || null })).eq("code", code);
  if (error) return { ok: false, message: error.message };
  revalidatePath("/skus");
  revalidatePath("/finance");
  return { ok: true, message: group ? `${code} grouped under ${group}.` : `${code} is on its own again.` };
}

/**
 * What the parcel actually weighs.
 *
 * Meesho and Flipkart both ask for the dead weight on the listing form, and
 * not one of the SKUs had it: every screen was falling back to the volumetric
 * figure. Weighing them is a job for the warehouse, so it is editable in the
 * SKU list rather than one SKU at a time in the Listing Kit.
 */
export async function setSkuWeight(code: string, value: string): Promise<{ ok: boolean; message: string }> {
  await requireStaff();
  const trimmed = value.trim();
  const grams = trimmed === "" ? null : Math.round(Number(trimmed));
  if (grams !== null && (!Number.isFinite(grams) || grams <= 0 || grams > 100000)) {
    return { ok: false, message: "Enter the weight in grams, between 1 and 100000." };
  }

  const supabase = await createClient();
  const { error } = await supabase.from("sku_listings")
    .upsert(payload({ sku: code, weight_g: grams }), { onConflict: "sku" });
  if (error) return { ok: false, message: error.message };

  revalidatePath("/skus");
  revalidatePath("/listing-kit");
  return { ok: true, message: grams === null ? `${code} weight cleared.` : `${code} is ${grams} g.` };
}

export async function setFlipkartMapping(rawSku: string, value: boolean): Promise<{ ok: boolean; message: string }> {
  await requireStaff();
  const supabase = await createClient();
  const { error } = await supabase.from("sku_mappings").update(payload({ flipkart_mapping: value })).eq("raw_sku", rawSku);
  if (error) return { ok: false, message: error.message };
  revalidatePath("/skus");
  return { ok: true, message: value ? "Benchmarked at the mapping margin." : "Back to the own-listing margin." };
}

/**
 * The group a new SKU belongs to, worked out from its own name.
 *
 * Sizes of one product are named for it: `(I) LATERAL 25` is a size of
 * `(I) LATERAL`. So a new code is joined to an existing group when what
 * follows the group's name is only a size - digits, perhaps a decimal and a
 * unit. `(I) LATERAL CUTTER` is a different product, not a size, and is left
 * alone. The longest matching group wins, so a size never lands in a shorter
 * group that happens to share a prefix.
 */
const SIZE = /^\d+(\.\d+)?\s?(k|kg|g|gm|mm|cm|m|ft|in|inch|l|ltr|qt|pcs|pack)?$/i;

async function groupFor(code: string): Promise<string | null> {
  const supabase = await createClient();
  const { data } = await supabase.from("master_skus")
    .select("product_group").not("product_group", "is", null).order("product_group");
  const groups = [...new Set(((data ?? []) as { product_group: string | null }[])
    .map((r) => r.product_group).filter((v): v is string => !!v))]
    .sort((a, b) => b.length - a.length);

  const upper = code.toUpperCase();
  for (const g of groups) {
    const prefix = `${g.toUpperCase()} `;
    if (!upper.startsWith(prefix)) continue;
    if (SIZE.test(code.slice(g.length).trim())) return g;
  }
  return null;
}

export async function addMasterSku(form: FormData): Promise<{ ok: boolean; message: string }> {
  await requireStaff();
  const code = String(form.get("code") ?? "").replace(/\s+/g, " ").trim();
  const category = String(form.get("category") ?? "");
  if (!code || code.length > 300) return { ok: false, message: "Enter a Master SKU between 1 and 300 characters." };
  if (!CATEGORIES.includes(category as (typeof CATEGORIES)[number])) return { ok: false, message: "Choose a category." };

  const group = await groupFor(code);
  const supabase = await createClient();
  const { error } = await supabase.from("master_skus")
    .insert(payload({ code, category, product_group: group }));
  if (error) {
    return { ok: false, message: error.code === "23505" ? "That Master SKU already exists." : error.message };
  }
  revalidatePath("/skus");
  return {
    ok: true,
    message: group ? `${code} added and grouped under ${group}.` : `${code} added.`,
  };
}

/** Renames go through the database RPC so links, recipes and pricing move atomically. */
export async function renameMasterSku(original: string, code: string, category: string): Promise<{ ok: boolean; message: string }> {
  await requireStaff();
  const supabase = await createClient();
  const { error } = await supabase.rpc("edit_master_sku" as never, {
    original_code: original, new_code: code.replace(/\s+/g, " ").trim(), new_category: category,
  } as never);
  if (error) return { ok: false, message: error.message };
  revalidatePath("/skus");
  return { ok: true, message: "Master SKU updated." };
}

export async function deleteMasterSku(code: string): Promise<{ ok: boolean; message: string }> {
  await requireStaff();
  const supabase = await createClient();
  const { error } = await supabase.from("master_skus").delete().eq("code", code);
  if (error) return { ok: false, message: error.message };
  revalidatePath("/skus");
  return { ok: true, message: `${code} deleted.` };
}

export async function mapRawSku(rawSku: string, masterCode: string): Promise<{ ok: boolean; message: string }> {
  await requireStaff();
  const supabase = await createClient();

  // If the imported Flipkart listing sheet says this SKU sells on Flipkart's
  // mapping, the new row starts with that switch already on. Otherwise merging
  // a mapped listing would quietly drop it to the own-listing margin, and its
  // settlement would then be compared against the wrong target price.
  const { data: listed } = await supabase
    .from("flipkart_listing_skus").select("sku").eq("mapping", true);
  const key = normSku(rawSku);
  const onMapping = (listed ?? []).some((f) => normSku((f as { sku: string }).sku) === key);

  const { error } = await supabase.from("sku_mappings").upsert(
    payload({ raw_sku: rawSku, master_code: masterCode, ...(onMapping ? { flipkart_mapping: true } : {}) }),
    { onConflict: "raw_sku" },
  );
  if (error) return { ok: false, message: error.message };
  revalidatePath("/skus");
  // The catalog screens show the same match, and a SKU is now matched from
  // there as well as from the SKUs page.
  revalidatePath("/meesho-catalog");
  revalidatePath("/flipkart-catalog");
  return {
    ok: true,
    message: onMapping
      ? `${rawSku} merged into ${masterCode}, on Flipkart mapping.`
      : `${rawSku} merged into ${masterCode}.`,
  };
}
