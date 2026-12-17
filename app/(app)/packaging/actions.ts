"use server";
import { revalidatePath } from "next/cache";
import { requireStaff } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { payload } from "@/lib/rows";
import { MATERIAL_KINDS, type MaterialKind, type RecipeItem } from "@/lib/packaging";

type Result = { ok: boolean; message: string };

const positive = (v: FormDataEntryValue | null) => {
  const n = Number(String(v ?? "").trim());
  return Number.isFinite(n) && n > 0 ? n : null;
};

/** What one Master SKU is packed in. An empty recipe clears the row. */
export async function saveRecipe(sku: string, items: RecipeItem[]): Promise<Result> {
  await requireStaff();
  if (!sku.trim()) return { ok: false, message: "Which SKU?" };

  const clean = items.filter((i) => i.material_id && i.quantity > 0);
  const supabase = await createClient();
  const { error } = await supabase
    .from("packaging_recipes")
    .upsert(payload({ sku, items: clean, updated_at: new Date().toISOString() }), { onConflict: "sku" });
  if (error) return { ok: false, message: error.message };

  revalidatePath("/packaging");
  return { ok: true, message: "Saved." };
}

/** Add a material, or change one. Rate comes from the pricing mode, never from both. */
export async function saveMaterial(form: FormData): Promise<Result> {
  await requireStaff();

  const kind = String(form.get("kind") ?? "") as MaterialKind;
  const size = String(form.get("size") ?? "").trim();
  const mode = String(form.get("pricing_mode") ?? "unit") as "unit" | "kg" | "roll";
  if (!MATERIAL_KINDS.includes(kind)) return { ok: false, message: "Choose a type." };
  if (!size) return { ok: false, message: "Enter a size." };

  const purchase = positive(form.get("purchase_price"));
  const pieces = positive(form.get("pieces_per_kg"));
  const width = positive(form.get("roll_width_cm"));
  const length = positive(form.get("roll_length_m"));
  const rate = positive(form.get("rate"));

  if (mode === "unit" && rate === null) return { ok: false, message: "Enter the price per piece." };
  if (mode === "kg" && (purchase === null || pieces === null)) return { ok: false, message: "Enter the pack price and how many pieces it holds." };
  if (mode === "roll" && (purchase === null || width === null || length === null)) return { ok: false, message: "Enter the roll price, its width in cm and its length in m." };

  // A Meesho or Flipkart bag goes by a code - M1, F3 - so what it actually
  // measures is worth keeping beside it. Blank is allowed: a box's size is
  // already its measurements.
  const bagSize = String(form.get("bag_size") ?? "").trim();

  const row = {
    kind, size, pricing_mode: mode, bag_size: bagSize || null,
    rate: mode === "unit" ? rate : 0,
    purchase_price: mode === "unit" ? null : purchase,
    pieces_per_kg: mode === "kg" ? pieces : null,
    roll_width_cm: mode === "roll" ? width : null,
    roll_length_m: mode === "roll" ? length : null,
    updated_at: new Date().toISOString(),
  };

  const supabase = await createClient();
  const id = String(form.get("id") ?? "").trim();
  const { error } = id
    ? await supabase.from("packaging_materials").update(payload(row)).eq("id", id)
    : await supabase.from("packaging_materials").insert(payload(row));
  if (error) return { ok: false, message: error.message };

  revalidatePath("/packaging");
  return { ok: true, message: id ? "Saved." : "Added." };
}

export async function deleteMaterial(id: string): Promise<Result> {
  await requireStaff();
  const supabase = await createClient();
  const { error } = await supabase.from("packaging_materials").delete().eq("id", id);
  if (error) return { ok: false, message: error.message };
  revalidatePath("/packaging");
  return { ok: true, message: "Deleted." };
}
