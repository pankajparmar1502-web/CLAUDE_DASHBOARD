/** Packaging materials and per-SKU recipes. Costs never enter sales or finance totals. */
export const MATERIAL_KINDS = ["loose", "bubble", "box", "meesho", "flipkart", "printing", "tape"] as const;
export type MaterialKind = (typeof MATERIAL_KINDS)[number];

export const MATERIAL_LABELS: Record<MaterialKind, string> = {
  loose: "Loose bag", bubble: "Bubble (cm)", box: "Box (inches)",
  meesho: "Meesho bag", flipkart: "Flipkart bag", printing: "Printing label", tape: "Tape",
};

export type Material = {
  id: string; kind: MaterialKind; size: string; rate: number;
  pricing_mode: "unit" | "kg" | "roll";
  purchase_price: number | null; pieces_per_kg: number | null;
  roll_width_cm: number | null; roll_length_m: number | null; bag_size: string | null;
};
export type RecipeItem = { material_id: string; quantity: number; width_cm?: number; length_cm?: number };
export type Recipe = { sku: string; items: RecipeItem[] };

/**
 * "kg" mode is pack price divided by pieces - a KG of loose bags, or a roll of
 * printing labels. "roll" mode is a bubble roll priced per square centimetre:
 * a standard 100 m by 1 m roll is 1,000,000 cm squared.
 */
export function materialUnitRate(material: Material): number | null {
  if (material.pricing_mode === "kg") {
    return material.purchase_price != null && material.pieces_per_kg
      ? material.purchase_price / material.pieces_per_kg : null;
  }
  if (material.pricing_mode === "roll") {
    return material.purchase_price != null && material.roll_width_cm && material.roll_length_m
      ? material.purchase_price / (material.roll_width_cm * material.roll_length_m * 100) : null;
  }
  return Number(material.rate);
}

export function materialUsageCost(item: RecipeItem, material: Material): number | null {
  const rate = materialUnitRate(material);
  if (rate === null) return null;
  if (material.pricing_mode === "roll") {
    if (!item.width_cm || !item.length_cm) return null;
    return rate * item.width_cm * item.length_cm * item.quantity;
  }
  return rate * item.quantity;
}

/** Every printing material - the label and the review card - is charged once per order. */
export function printingLabelCost(materials: Material[]): number {
  return materials
    .filter((m) => m.kind === "printing")
    .reduce((sum, m) => sum + (materialUnitRate(m) ?? 0), 0);
}

export function packagingCost(items: RecipeItem[], materials: Material[], platform: "meesho" | "flipkart"): number | null {
  let total = printingLabelCost(materials);
  for (const item of items) {
    const material = materials.find((m) => m.id === item.material_id);
    if (!material) return null;
    if (material.kind === "printing") continue;            // already counted once above
    if ((material.kind === "meesho" || material.kind === "flipkart") && material.kind !== platform) continue;
    const cost = materialUsageCost(item, material);
    if (cost === null) return null;
    total += cost;
  }
  return Math.round((total + Number.EPSILON) * 100) / 100;
}

/** How a recipe's use of one material kind reads in the table. */
export function describeUse(items: RecipeItem[], materials: Material[], kind: MaterialKind): string {
  const parts: string[] = [];
  for (const item of items) {
    const material = materials.find((m) => m.id === item.material_id);
    if (!material || material.kind !== kind) continue;
    if (material.pricing_mode === "roll" && item.width_cm && item.length_cm) {
      parts.push(`${item.width_cm} x ${item.length_cm} cm${item.quantity > 1 ? ` x ${item.quantity}` : ""}`);
    } else {
      parts.push(`${material.size}${item.quantity > 1 ? ` x ${item.quantity}` : ""}`);
    }
  }
  return parts.join(", ");
}
