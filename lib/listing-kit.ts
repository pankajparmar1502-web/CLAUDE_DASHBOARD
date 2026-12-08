/**
 * What a Master SKU still needs before it can be listed. Nothing is stored -
 * the popup and the SKUs table both call this over the same data, so they can
 * never disagree, and a card turns green the moment the data exists.
 */
export type ListingContent = {
  sku: string;
  product_title: string | null;
  description: string | null;
  keywords: string | null;
  length_cm: number | null;
  width_cm: number | null;
  height_cm: number | null;
  weight_g: number | null;
};

export type Gap = "Title" | "Description" | "Keywords" | "Dimensions" | "Product photos";

export function listingGaps(
  content: ListingContent | undefined,
  photoCount: number,
): Gap[] {
  const gaps: Gap[] = [];
  const has = (v: string | null | undefined) => !!v && v.trim().length > 0;
  if (!has(content?.product_title)) gaps.push("Title");
  if (!has(content?.description)) gaps.push("Description");
  if (!has(content?.keywords)) gaps.push("Keywords");
  const dims = content && content.length_cm && content.width_cm && content.height_cm && content.weight_g;
  if (!dims) gaps.push("Dimensions");
  if (photoCount <= 0) gaps.push("Product photos");
  return gaps;
}

/** Seeds packet weight: packet cost divided by the 1 kg rate, times 1000. */
export function seedPacketGrams(packetCost: number | null, ratePerKg: number | null): number | null {
  if (!packetCost || !ratePerKg || ratePerKg <= 0) return null;
  return Math.round((packetCost / ratePerKg) * 1000);
}
