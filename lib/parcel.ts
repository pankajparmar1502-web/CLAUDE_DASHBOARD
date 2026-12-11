/**
 * Parcel size and listing weight.
 *
 * Both marketplaces charge on the greater of the actual weight and the
 * volumetric weight, so the listing weight is worked out here from the parcel
 * the SKU actually ships in rather than typed in by hand for each listing.
 *
 * The size comes from the packaging recipe: the box if one is used, otherwise
 * the courier bag chosen for that marketplace. Bag and box sizes are recorded
 * in inches, which is how they are bought, and converted here.
 */
import type { Material, RecipeItem } from "./packaging";

export const INCH_CM = 2.54;
/** A bag-only parcel has no printed height; couriers treat it as this deep. */
export const BAG_HEIGHT_CM = 5;
/** Both marketplaces divide by this to turn cm³ into a billable weight. */
export const VOLUMETRIC_DIVISOR = 5000;

export type Platform = "meesho" | "flipkart";

export type Parcel = {
  lengthCm: number; widthCm: number; heightCm: number;
  /** What the size was read off, for the screen to show. */
  from: string;
  /** The packing material itself, named the way the Packaging screen names it. */
  material: string | null;
  /** Its printed size, in the inches it is bought in. */
  materialSize: string | null;
  /** True when a person typed it in rather than it coming from the recipe. */
  manual: boolean;
};

const round1 = (n: number) => Math.round(n * 10) / 10;

/** "6.5 × 8", "10*7*3", "20× 16.5" — separators and spacing vary by who typed it. */
export function parseDims(size: string | null | undefined): number[] {
  if (!size) return [];
  return size
    .split(/[×x*]/i)
    .map((part) => Number(part.trim().replace(/[^\d.]/g, "")))
    .filter((n) => Number.isFinite(n) && n > 0);
}

/**
 * The parcel for one marketplace. A box wins over a bag, because when a box is
 * packed the bag only wraps it; longest side is taken as the length so two
 * parcels of the same bag never read differently.
 */
export function parcelFor(
  items: RecipeItem[] | undefined,
  materials: Material[],
  platform: Platform,
  override?: { lengthCm?: number | null; widthCm?: number | null; heightCm?: number | null },
): Parcel | null {
  const l = override?.lengthCm, w = override?.widthCm, h = override?.heightCm;
  if (l && w && h) {
    return {
      lengthCm: round1(l), widthCm: round1(w), heightCm: round1(h),
      from: "Entered by hand", material: null, materialSize: null, manual: true,
    };
  }

  if (!items?.length) return null;
  const byId = new Map(materials.map((m) => [m.id, m]));
  const used = items.flatMap((i) => byId.get(i.material_id) ?? []);

  const box = used.find((m) => m.kind === "box");
  if (box) {
    const d = parseDims(box.size).sort((a, b) => b - a);
    if (d.length >= 3) {
      return {
        lengthCm: round1(d[0]! * INCH_CM), widthCm: round1(d[1]! * INCH_CM), heightCm: round1(d[2]! * INCH_CM),
        from: "From the packaging recipe", material: `Box ${box.size}`, materialSize: `${box.size} in`, manual: false,
      };
    }
  }

  const bag = used.find((m) => m.kind === platform);
  if (bag) {
    const d = parseDims(bag.bag_size).sort((a, b) => b - a);
    if (d.length >= 2) {
      return {
        lengthCm: round1(d[0]! * INCH_CM), widthCm: round1(d[1]! * INCH_CM), heightCm: BAG_HEIGHT_CM,
        from: `Courier bag, ${BAG_HEIGHT_CM} cm deep`, material: `Bag ${bag.size}`,
        materialSize: `${bag.bag_size} in`, manual: false,
      };
    }
    // The bag is in the recipe but its inch size was never recorded.
    return null;
  }

  return null;
}

/** Grams, from the rounded centimetres the screen shows, so the two agree. */
export const volumetricGrams = (p: Parcel) =>
  Math.round((p.lengthCm * p.widthCm * p.heightCm) / VOLUMETRIC_DIVISOR * 1000);

/**
 * Weight read off the SKU's own name, for the categories sold by weight.
 * "1 KG" is 1000 g, "500 GM" is 500 g, "1.5 LTR" is treated as 1500 g.
 */
export function weightFromName(sku: string): number | null {
  const m = sku.match(/(\d+(?:\.\d+)?)\s*(KGS?|GMS?|GRAMS?|G|LTRS?|LTS?|L|ML)\b/i);
  if (!m) return null;
  const n = Number(m[1]);
  if (!Number.isFinite(n) || n <= 0) return null;
  const unit = m[2]!.toUpperCase();
  if (/^(KGS?|LTRS?|LTS?|L)$/.test(unit)) return Math.round(n * 1000);
  return Math.round(n);
}

export type Weight = {
  /** What the marketplace will charge on. */
  listingG: number;
  actualG: number | null;
  volumetricG: number;
  /** Which of the two decided it, for the screen to say so. */
  basis: "actual" | "volumetric";
};

/**
 * Marketplaces bill on whichever is greater. Where no actual weight is known
 * the volumetric figure stands alone — and the screen says "Actual not
 * available" rather than presenting a guess as the product's weight.
 */
export function listingWeight(parcel: Parcel, actualG: number | null): Weight {
  const volumetricG = volumetricGrams(parcel);
  const actual = actualG && actualG > 0 ? Math.round(actualG) : null;
  const useActual = actual !== null && actual > volumetricG;
  return { listingG: useActual ? actual : volumetricG, actualG: actual, volumetricG, basis: useActual ? "actual" : "volumetric" };
}

export const formatParcel = (p: Parcel) => `${p.lengthCm} × ${p.widthCm} × ${p.heightCm} cm`;
