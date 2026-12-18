import { requireStaff } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { readAll } from "@/lib/orders";
import {
  packagingCost, describeUse, materialUnitRate, printingLabelCost,
  type Material, type RecipeItem,
} from "@/lib/packaging";
import { PackagingView, type PackagingRow, type MaterialRow } from "./packaging-view";

export const dynamic = "force-dynamic";

export default async function PackagingPage() {
  await requireStaff();
  const supabase = await createClient();

  const [masters, materialsRaw, recipesRaw] = await Promise.all([
    readAll<{ code: string; category: string }>((a, b) =>
      supabase.from("master_skus").select("code,category").order("code").range(a, b)),
    readAll<Material>((a, b) =>
      supabase.from("packaging_materials")
        .select("id,kind,size,rate,pricing_mode,purchase_price,pieces_per_kg,roll_width_cm,roll_length_m,bag_size")
        .order("kind").order("size").range(a, b)),
    readAll<{ sku: string; items: unknown }>((a, b) =>
      supabase.from("packaging_recipes").select("sku,items").order("sku").range(a, b)),
  ]);

  const recipes = new Map<string, RecipeItem[]>();
  for (const r of recipesRaw) {
    recipes.set(r.sku, Array.isArray(r.items) ? (r.items as RecipeItem[]) : []);
  }

  // Every printing material is charged once per order, never through a recipe.
  const printing = Math.round((printingLabelCost(materialsRaw) + Number.EPSILON) * 100) / 100;

  const rows: PackagingRow[] = masters.map((m) => {
    const items = recipes.get(m.code) ?? [];
    return {
      sku: m.code,
      category: m.category,
      items,
      meesho: items.length ? packagingCost(items, materialsRaw, "meesho") : null,
      flipkart: items.length ? packagingCost(items, materialsRaw, "flipkart") : null,
      loose: describeUse(items, materialsRaw, "loose"),
      bubble: describeUse(items, materialsRaw, "bubble"),
      box: describeUse(items, materialsRaw, "box"),
      meeshoBag: describeUse(items, materialsRaw, "meesho"),
      flipkartBag: describeUse(items, materialsRaw, "flipkart"),
      tape: describeUse(items, materialsRaw, "tape"),
    };
  });

  const materials: MaterialRow[] = materialsRaw.map((m) => ({
    id: m.id, kind: m.kind, size: m.size,
    mode: m.pricing_mode,
    unitRate: materialUnitRate(m),
    purchasePrice: m.purchase_price,
    piecesPerKg: m.pieces_per_kg,
    rollWidthCm: m.roll_width_cm,
    rollLengthM: m.roll_length_m,
    bagSize: m.bag_size,
  }));

  return <PackagingView rows={rows} materials={materials} printing={printing} />;
}
