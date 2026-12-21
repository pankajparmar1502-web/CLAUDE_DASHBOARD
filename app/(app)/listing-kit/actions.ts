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
 * The parcel size is not written here. It comes from the packaging recipe, so
 * a save of the listing text must leave any stored size exactly as it is
 * rather than clearing it.
 */
export async function saveListing(form: FormData): Promise<Result> {
  await requireStaff();
  const sku = String(form.get("sku") ?? "").trim();
  if (!sku) return { ok: false, message: "Which SKU?" };

  // The marketplaces refuse a title past 300 characters, so it is stopped
  // here rather than at the upload, where the whole batch fails.
  const title = String(form.get("product_title") ?? "").trim();
  // Every export of a server-action module must be an async function, so the
  // limit is stated here as well as in the form.
  const TITLE_MAX = 300;
  if (title.length > TITLE_MAX) {
    return {
      ok: false,
      message: `The title is ${title.length} characters. Marketplaces take ${TITLE_MAX}; cut ${title.length - TITLE_MAX}.`,
    };
  }

  const row = {
    sku,
    product_title: title,
    description: String(form.get("description") ?? "").trim(),
    keywords: String(form.get("keywords") ?? "").trim(),
    weight_g: numOrNull(form.get("weight_g")),
    updated_at: new Date().toISOString(),
  };

  const supabase = await createClient();
  const { error } = await supabase.from("sku_listings").upsert(payload(row), { onConflict: "sku" });
  if (error) return { ok: false, message: error.message };

  revalidatePath("/listing-kit");
  revalidatePath("/skus");
  return { ok: true, message: "Saved." };
}
