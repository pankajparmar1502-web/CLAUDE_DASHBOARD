/*
 * Seed bought by the kilo, sold by the packet.
 *
 * Seed arrives in sacks and is weighed into small packets that all hold the
 * same worth of seed, not the same weight: a costly seed gets fewer grams than
 * a cheap one. So the shelf is counted in kilos and a sale takes off whatever
 * fraction of a kilo that packet held, worked out from the seed's own rate.
 */

/** What one sold packet holds, in rupees of seed at the buying rate. */
export const SEED_PACK_VALUE = 7;

/**
 * Kilos of seed in one sold packet, or null when the rate is unknown.
 *
 * Without a per-kg rate there is nothing to divide by, and guessing a weight
 * would quietly drain the shelf at the wrong speed.
 */
export function seedPackKg(ratePerKg: number | null | undefined): number | null {
  const rate = Number(ratePerKg ?? 0);
  if (!rate || rate <= 0) return null;
  return SEED_PACK_VALUE / rate;
}
