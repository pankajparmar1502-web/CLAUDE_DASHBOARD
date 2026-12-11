"use server";
import { revalidatePath } from "next/cache";
import { requireStaff } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { payload } from "@/lib/rows";

type Result = { ok: boolean; message: string };

const numOrNull = (v: FormDataEntryValue | null) => {
  const s = String(v ?? "").trim();
  if (!s) return null;
  const n = Number(s);
  return Number.isFinite(n) && n > 0 ? n : null;
};

/**
 * Listing content for one Master SKU.
 *
 * The per-marketplace sizes are overrides: left empty they stay null, and the
 * parcel falls back to whatever the packaging recipe says, which is where the
 * size should normally come from.
 */
export async function saveListing(form: FormData): Promise<Result> {
  await requireStaff();
  const sku = String(form.get("sku") ?? "").trim();
  if (!sku) return { ok: false, message: "Which SKU?" };

  const row = {
    sku,
    product_title: String(form.get("product_title") ?? "").trim(),
    description: String(form.get("description") ?? "").trim(),
    keywords: String(form.get("keywords") ?? "").trim(),
    weight_g: numOrNull(form.get("weight_g")),
    meesho_length_cm: numOrNull(form.get("meesho_length_cm")),
    meesho_width_cm: numOrNull(form.get("meesho_width_cm")),
    meesho_height_cm: numOrNull(form.get("meesho_height_cm")),
    flipkart_length_cm: numOrNull(form.get("flipkart_length_cm")),
    flipkart_width_cm: numOrNull(form.get("flipkart_width_cm")),
    flipkart_height_cm: numOrNull(form.get("flipkart_height_cm")),
    updated_at: new Date().toISOString(),
  };

  const supabase = await createClient();
  const { error } = await supabase.from("sku_listings").upsert(payload(row), { onConflict: "sku" });
  if (error) return { ok: false, message: error.message };

  revalidatePath("/listing-kit");
  revalidatePath("/skus");
  return { ok: true, message: "Saved." };
}
