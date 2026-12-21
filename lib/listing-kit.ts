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

export type Gap =
  | "Title" | "Description" | "Keywords" | "Shipping size" | "Product photos"
  /** `Photos: VANYORA, VRIKSHAA` - some accounts have them, these do not. */
  | `Photos: ${string}`;

/**
 * `hasPackagingSize` is true when the SKU has a packaging recipe that gives a
 * parcel size on its own. The shipping size is normally read off that recipe,
 * so a SKU with one is not short of anything just because nobody typed the
 * centimetres in by hand.
 */
export function listingGaps(
  content: ListingContent | undefined,
  photoCount: number,
  hasPackagingSize = false,
  /**
   * Seller accounts that still have no photo for this SKU.
   *
   * A photo in one account's folder does not list the product in another: each
   * account uploads its own catalogue. So a SKU is only ready once every
   * account has one, and counting photos across all of them called a SKU
   * complete when two accounts out of four had nothing.
   */
  accountsWithoutPhotos: string[] = [],
): Gap[] {
  const gaps: Gap[] = [];
  const has = (v: string | null | undefined) => !!v && v.trim().length > 0;
  if (!has(content?.product_title)) gaps.push("Title");
  if (!has(content?.description)) gaps.push("Description");
  if (!has(content?.keywords)) gaps.push("Keywords");
  if (!hasPackagingSize) gaps.push("Shipping size");
  if (photoCount <= 0) gaps.push("Product photos");
  else if (accountsWithoutPhotos.length) {
    gaps.push(`Photos: ${accountsWithoutPhotos.join(", ")}`);
  }
  return gaps;
}

/** Seeds packet weight: packet cost divided by the 1 kg rate, times 1000. */
export function seedPacketGrams(packetCost: number | null, ratePerKg: number | null): number | null {
  if (!packetCost || !ratePerKg || ratePerKg <= 0) return null;
  return Math.round((packetCost / ratePerKg) * 1000);
}
