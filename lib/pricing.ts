import { normSku } from "@/lib/sku";

/**
 * Target selling price. Advertisement and margin are shares of the final
 * selling price, not mark-ups on cost, which is why the subtotal is divided
 * rather than multiplied.
 */
export const ADVERTISEMENT_PERCENT = 10;
export const MARGIN_PERCENT = 30;
export const MAPPING_MARGIN_PERCENT = 10;   // a competitor listing is market-led, so the floor is tighter

/**
 * What the buyer pays on top of our selling price.
 *
 * Our own settlement shows only what the marketplace deducts from us - about
 * thirty rupees of shipping - never what it charges the buyer. These are the
 * figures the business works to, so they are stated here rather than derived.
 */
export const MARKETPLACE_FEE = 99;

/** Forward shipping the buyer pays, by the weight the parcel is billed at. */
export const FORWARD_SHIPPING: { uptoG: number; charge: number }[] = [
  { uptoG: 500, charge: 150 },
  { uptoG: 1000, charge: 180 },
  { uptoG: 1500, charge: 210 },
  { uptoG: 2000, charge: 250 },
  { uptoG: 2500, charge: 300 },
];

/** The heaviest slab stands for anything above it. */
export const SHIPPING_ABOVE_TOP = 300;

export function forwardShipping(weightG: number | null): number {
  if (weightG === null || !Number.isFinite(weightG) || weightG <= 0) return FORWARD_SHIPPING[0]!.charge;
  return FORWARD_SHIPPING.find((s) => weightG <= s.uptoG)?.charge ?? SHIPPING_ABOVE_TOP;
}

/**
 * The MRP for a selling price, rounded up to the next price ending in 9.
 *
 * MRP is what the buyer sees struck through, so it is built the way the buyer
 * reaches the product: our price, the marketplace's fee, and the shipping for
 * that weight. Rounded up, never down - a marketplace refuses a listing whose
 * MRP sits below its selling price.
 */
export function mrpFrom(sellingPrice: number | null, weightG: number | null = null): number | null {
  if (sellingPrice === null || !Number.isFinite(sellingPrice) || sellingPrice <= 0) return null;
  const raised = Math.ceil(sellingPrice + MARKETPLACE_FEE + forwardShipping(weightG));
  return raised + ((9 - (raised % 10)) % 10);
}
export const FIXED_COST = 10;
export const SEEDS_PURCHASE_COST = 7;
export const SEEDS_TRANSPORT_COST = 0.1;
export const PLANTS_TRANSPORT_COST = 2;
export const MIN_DISPATCHES = 5;            // below this, returns are too few to be a rate

export type PricingInput = {
  sku: string; purchase_cost: number; hsn_code: string; gst_percent: number;
  fixed_cost: number; transport_cost: number;
  advertisement_percent: number; margin_percent: number;
  purchase_rate_per_kg: number | null;
};
export type Platform = "Meesho" | "Flipkart";
export type Sources = { dispatches: number; customerReturns: number; averageReturnCost: number | null };

const round = (v: number) => Math.round((v + Number.EPSILON) * 100) / 100;
const normalise = (c: string) => c.trim().toLowerCase().replace(/\s+/g, " ");

export const isSeeds = (category: string) => ["seeds", "vegetable seeds"].includes(normalise(category));
export const isPlants = (category: string) => normalise(category) === "plants";

export function defaultHsn(category: string): string {
  if (isPlants(category)) return "0602";
  if (isSeeds(category)) return "1209";
  return "";
}

/** Fixed cost is always 10 rupees; Seeds transport is always 0.10 (business rules). */
export function effectiveInput(input: PricingInput, category: string): PricingInput {
  return {
    ...input,
    hsn_code: input.hsn_code?.trim() || defaultHsn(category),
    fixed_cost: FIXED_COST,
    transport_cost: isSeeds(category) ? SEEDS_TRANSPORT_COST : input.transport_cost,
  };
}

export type Breakdown = {
  gst: number; returnBurden: number | null; packaging: number | null; subtotal: number | null;
  sellingPrice: number | null; advertising: number | null; margin: number | null;
};

export function calculatePricing(input: PricingInput, packaging: number | null, sources: Sources): Breakdown {
  const gst = (input.purchase_cost * input.gst_percent) / 100;
  const returnPercent = sources.dispatches >= MIN_DISPATCHES
    ? (sources.customerReturns / sources.dispatches) * 100
    : 0;
  const returnBurden = returnPercent === 0
    ? 0
    : sources.averageReturnCost === null ? null : (sources.averageReturnCost * returnPercent) / 100;

  const subtotal = packaging === null || returnBurden === null
    ? null
    : input.purchase_cost + gst + input.fixed_cost + input.transport_cost + packaging + returnBurden;

  const adPercent = input.advertisement_percent ?? ADVERTISEMENT_PERCENT;
  const marginPercent = input.margin_percent ?? MARGIN_PERCENT;
  const sellingPrice = subtotal === null || adPercent + marginPercent >= 100
    ? null
    : round(subtotal / (1 - (adPercent + marginPercent) / 100));

  return {
    gst: round(gst),
    returnBurden: returnBurden === null ? null : round(returnBurden),
    packaging,
    subtotal: subtotal === null ? null : round(subtotal),
    sellingPrice,
    advertising: sellingPrice === null ? null : round((sellingPrice * adPercent) / 100),
    margin: sellingPrice === null ? null : round((sellingPrice * marginPercent) / 100),
  };
}

/** The margin a counter sale carries, where no marketplace takes a cut. */
export const SHOP_MARGIN_PERCENT = 30;

/**
 * What the same goods cost to sell across the counter.
 *
 * A shop sale carries none of the marketplace's weight: nothing comes back as
 * a return, no advertising is bought for it, no courier bag is used, and no
 * marketplace fee is deducted. What is left is what the goods cost us to have
 * on the shelf, with our own margin on top.
 */
export function shopPricing(input: PricingInput, marginPercent = SHOP_MARGIN_PERCENT): Breakdown {
  const gst = (input.purchase_cost * input.gst_percent) / 100;
  const subtotal = input.purchase_cost + gst + input.fixed_cost + input.transport_cost;
  const sellingPrice = marginPercent >= 100 ? null : round(subtotal / (1 - marginPercent / 100));

  return {
    gst: round(gst),
    returnBurden: 0,
    packaging: 0,
    subtotal: round(subtotal),
    sellingPrice,
    advertising: 0,
    margin: sellingPrice === null ? null : round((sellingPrice * marginPercent) / 100),
  };
}

export type CategoryMargin = { margin: number; mapping: number; shop: number };

export function categoryMargins(rows: {
  category: string;
  margin_percent: number | string;
  mapping_margin_percent: number | string;
  shop_margin_percent?: number | string | null;
}[]) {
  return new Map(rows.map((r) => [normalise(r.category), {
    margin: Number(r.margin_percent),
    mapping: Number(r.mapping_margin_percent),
    shop: r.shop_margin_percent == null ? SHOP_MARGIN_PERCENT : Number(r.shop_margin_percent),
  }] as const));
}

export function categoryMargin(rules: Map<string, CategoryMargin> | undefined, category: string): CategoryMargin {
  return rules?.get(normalise(category))
    ?? { margin: MARGIN_PERCENT, mapping: MAPPING_MARGIN_PERCENT, shop: SHOP_MARGIN_PERCENT };
}

/**
 * The same costs, priced the way a mapped listing actually sells.
 *
 * Two things change. The margin tightens, because a mapped listing is sold
 * against a competitor's price rather than our own. And advertising comes out
 * altogether: on Flipkart's mapping we are not the ones paying for the ad, so
 * carrying a 10% ad allowance inside the price was asking the customer to fund
 * a cost that is never incurred — and it pushed the target price about 11%
 * above what the listing can sell at.
 */
export const mappingInput = (input: PricingInput, margin = MAPPING_MARGIN_PERCENT): PricingInput =>
  ({ ...input, margin_percent: margin, advertisement_percent: 0 });

/** Only Flipkart, and only a merged SKU marked as Mapping, is measured against the mapping price. */
export const targetInput = (input: PricingInput, platform: Platform, flipkartMapping: boolean, mappingMargin = MAPPING_MARGIN_PERCENT): PricingInput =>
  platform === "Flipkart" && flipkartMapping ? mappingInput(input, mappingMargin) : input;

export type Cell = { units: number; total: number };

/**
 * What the marketplace actually settled, against what we wanted. At or above
 * the target is a plus, below it is a minus.
 */
export function settlementVsPrice(own: Cell, mapped: Cell, ownPrice: number | null, mappingPrice: number | null) {
  const units = own.units + mapped.units;
  if (!units) return null;
  if (own.units > 0 && ownPrice === null) return null;
  if (mapped.units > 0 && mappingPrice === null) return null;
  const target = own.units * (ownPrice ?? 0) + mapped.units * (mappingPrice ?? 0);
  const received = round(own.total + mapped.total);
  const total = round(own.total + mapped.total - target);
  // `received` is the money the marketplace actually paid out for these units;
  // `total` is how far that sits from what the target price asked for.
  return {
    perUnit: round(total / units), total, price: round(target / units), units,
    received, receivedPerUnit: round(received / units), ok: total >= 0,
  };
}

/** Merged SKUs marked as Flipkart Mapping; case and spacing are ignored. */
export function mappingSkuKeys(mappings: { raw_sku: string; flipkart_mapping?: boolean | null }[]) {
  return new Set(mappings.flatMap((m) => (m.flipkart_mapping ? [normSku(m.raw_sku)] : [])));
}
