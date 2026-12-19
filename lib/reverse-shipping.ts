/**
 * Checking a reverse-shipping charge against the marketplace's own rate card.
 *
 * Every marketplace publishes what a return should cost: a base rate chosen by
 * weight, order value and how far the parcel travelled, plus a step rate above
 * the slab's floor. The settlement file reports all three facts on the order
 * row, so the charge can be worked out independently and compared with what was
 * actually taken. Where the two differ by more than a rupee, there is a case to
 * put to the marketplace.
 */

export type RateSlab = {
  platform: string; category: string;
  /** The marketplace's own name for the shelf, which is what the card is for. */
  sub_category: string | null;
  fee_type: "reverse_shipping" | "commission" | "fixed_fee";
  /** Null on the fees that are chosen by order value alone. */
  percent: number | null;
  weight_from: number | null; weight_to: number | null;
  value_from: number; value_to: number | null;
  zone: string | null;
  base_rate: number | null; extra_rate: number; extra_step: number;
};

export type ChargeFacts = {
  /** Billable weight: the greater of dead and volumetric, as couriers bill. */
  weight: number;
  value: number;
  zone: string;
  charged: number;
};

export type Verdict = {
  expected: number;
  charged: number;
  /** Positive means we were charged more than the card allows. */
  excess: number;
  slab: RateSlab;
};

const inBand = (v: number, from: number, to: number | null) =>
  v >= from && (to === null || v <= to);

/** The weight a courier bills: dead or volumetric, whichever is larger. */
export const billableWeight = (dead: number | null, volumetric: number | null) =>
  Math.max(Number(dead ?? 0), Number(volumetric ?? 0));

/**
 * The slab a charge falls in.
 *
 * Weight bands are read as "above the floor, up to and including the ceiling",
 * which is how the published table reads: a parcel of exactly 0.5 kg is in the
 * first band, and 0.51 kg is in the second.
 */
export function slabFor(slabs: RateSlab[], facts: ChargeFacts): RateSlab | null {
  const zone = facts.zone.trim().toLowerCase();
  const hit = slabs.filter((s) =>
    (s.zone ?? "").trim().toLowerCase() === zone
    && inBand(facts.value, s.value_from, s.value_to)
    && facts.weight > ((s.weight_from ?? 0) === 0 ? -1 : (s.weight_from ?? 0))
    && (s.weight_to === null || facts.weight <= s.weight_to));
  // Narrower bands win, so a 3 kg parcel takes the 2-3 band rather than 3-12.
  return hit.sort((a, b) => (a.weight_to ?? 1e9) - (b.weight_to ?? 1e9))[0] ?? null;
}

/** What the card says this shipment should have cost. */
export function expectedCharge(slab: RateSlab, weight: number): number {
  const base = slab.base_rate ?? 0;
  if (!slab.extra_rate || !slab.extra_step) return base;
  const above = Math.max(0, weight - (slab.weight_from ?? 0));
  const steps = Math.ceil(above / slab.extra_step);
  return base + steps * slab.extra_rate;
}

/**
 * A fee chosen by order value alone: the fixed fee as a flat amount, the
 * commission as a share of it. Returns null where no band covers the value,
 * because an unknown band is not the same as a fee of nothing.
 */
export function valueBandFee(slabs: RateSlab[], value: number): { expected: number; slab: RateSlab } | null {
  const slab = slabs.find((s) => inBand(value, s.value_from, s.value_to));
  if (!slab) return null;
  const expected = slab.percent !== null && slab.percent !== undefined
    ? Math.round(value * slab.percent) / 100
    : slab.base_rate ?? 0;
  return { expected: Math.round(expected * 100) / 100, slab };
}

/** How a value band reads in a sentence. */
export const describeBand = (s: RateSlab) =>
  `\u20b9${s.value_from}\u2013${s.value_to ?? "\u221e"}`
  + (s.percent !== null && s.percent !== undefined ? ` at ${s.percent}%` : "");

/** The whole check, or null when the card cannot speak to this shipment. */
export function checkCharge(slabs: RateSlab[], facts: ChargeFacts): Verdict | null {
  if (!facts.zone || !facts.charged) return null;
  const slab = slabFor(slabs, facts);
  if (!slab) return null;
  const expected = expectedCharge(slab, facts.weight);
  return {
    expected,
    charged: facts.charged,
    excess: Math.round((facts.charged - expected) * 100) / 100,
    slab,
  };
}

/** How a slab reads in a sentence, for a ticket that has to stand on its own. */
export const describeSlab = (s: RateSlab) =>
  `${s.weight_from ?? 0}\u2013${s.weight_to ?? "\u221e"} kg, `
  + `\u20b9${s.value_from}\u2013${s.value_to ?? "\u221e"}, ${s.zone}`;
