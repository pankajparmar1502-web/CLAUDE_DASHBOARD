/**
 * Fee claims, worked out from the marketplace's own rate cards.
 *
 * Lifted out of the screen so the same claims can be found without one being
 * open: the bot sends them the moment a settlement file lands, and a claim
 * found two different ways would be two different claims.
 */
import { checkCharge, billableWeight, describeSlab, describeBand, valueBandFee, type RateSlab } from "./reverse-shipping";
import { masterResolver } from "./sku";
import { rupees } from "./utils";
import { prettyDay, withinClaimDeadline } from "./ist";
import type { TicketRow } from "@/app/(app)/team-breakdown/tickets-card";

export type ChargedLine = {
  id: string; platform: string | null; firm: string | null;
  ref: string | null; sku: string | null; payment_date: string | null;
  return_charges: number | null; sale: number | null;
  commission: number | null; fixed_fee: number | null; return_type: string | null;
  sub_category: string | null; order_id: string | null;
  dead_weight: number | null; volumetric_weight: number | null; shipping_zone: string | null;
  /** Units on this settlement line. Flipkart charges its card per unit. */
  quantity: number | null;
};

export function buildFeeClaims(input: {
  charged: ChargedLine[];
  cards: RateSlab[];
  masters: { code: string; category: string }[];
  mappings: { raw_sku: string; master_code: string }[];
}): TicketRow[] {
  const { charged, cards, masters, mappings } = input;
  /**
   * Overcharged returns, one ticket each.
   *
   * A charge is only questioned where the rate card can speak to it: the
   * category must have a card saved, and the file must have reported the
   * weight and the zone. Anything else is left alone rather than guessed at,
   * because a ticket raised on a guess costs more goodwill than it recovers.
   */
  const toMaster = masterResolver(mappings, masters.map((m) => m.code));
  const categoryOf = new Map(masters.map((m) => [m.code, m.category]));
  // Keyed on the marketplace's own sub-category, which it writes on every
  // order row. Keying on our category instead put garden sprayers on the plant
  // container card and made almost every row look overcharged.
  const norm = (v: string | null) => (v ?? "").trim().toLowerCase().replace(/[^a-z0-9]+/g, "_");
  const byCategory = new Map<string, RateSlab[]>();
  for (const c of cards) {
    if (!c.sub_category) continue;
    const key = `${c.platform.toLowerCase()}|${norm(c.sub_category)}|${c.fee_type}`;
    byCategory.set(key, [...(byCategory.get(key) ?? []), c]);
  }

  const tickets: TicketRow[] = [];
  for (const l of charged) {
    /*
     * Past the marketplace's own deadline there is nothing to raise.
     *
     * Flipkart rejects a claim filed more than thirty days after the
     * settlement it disputes, so recommending those sends someone to spend a
     * morning on tickets that are refused on sight.
     */
    if (!withinClaimDeadline(l.platform, l.payment_date)) continue;

    const master = toMaster(l.sku);
    const category = master ? categoryOf.get(master) ?? "" : "";
    if (!category) continue;
    const platform = (l.platform ?? "").toLowerCase();
    // Meesho writes no sub-category because its reverse card does not have
    // one: a single price covers every category and every courier.
    const isMeesho = (l.platform ?? "").toLowerCase() === "meesho";
    const shelf = norm(l.sub_category) || (isMeesho ? "all" : "");
    if (!shelf) continue;
    const slabsOf = (fee: string) => byCategory.get(`${platform}|${shelf}|${fee}`) ?? [];
    const value = Math.abs(Number(l.sale ?? 0));
    const day = l.payment_date?.slice(0, 10) ?? "";
    const account = `${l.firm ?? "Unassigned"} · ${l.platform ?? "Unknown"}`;
    const returned = !!l.return_type && l.return_type.trim().toLowerCase() !== "na";
    // Flipkart's support form takes the OD-prefixed order id; the item id it
    // bills against is rejected there. Both go in, the usable one first.
    const formId = l.order_id ?? l.ref ?? "";
    const head = [
      `Order ID: ${formId}`,
      `Order item ID: ${l.ref}`,
      `SKU: ${l.sku ?? "—"}  |  Sub-category: ${l.sub_category}`,
      `Settled on: ${day ? prettyDay(day) : "—"}  |  Seller account: ${account}`,
      `Order item value: ${rupees(value)}`,
      "",
    ];
    const common = {
      platform: l.platform ?? "", firm: l.firm ?? "", account,
      ref: formId, itemRef: l.ref ?? "", sku: l.sku ?? "", day,
      category: l.sub_category ?? category, value,
      // Carried through for the weight-correction sheet, which asks for the
      // parcel's own weight in grams.
      deadWeight: l.dead_weight ?? null,
      kind: "fee" as const, score: 0, reasons: [], sameDay: true,
    };

    /**
     * Meesho prices reverse shipping by weight alone, one price for every
     * category and courier, and its settlement file reports no weight at all.
     * So the slab cannot be worked out per order - but a charge above the
     * highest published bucket is wrong whatever the parcel weighed, and that
     * is a claim we can make without guessing.
     */
    const revMeesho = Math.abs(Number(l.return_charges ?? 0));
    const topBucket = isMeesho
      ? slabsOf("reverse_shipping")
        .filter((c) => c.base_rate !== null)
        .sort((a, b) => (b.weight_to ?? 0) - (a.weight_to ?? 0))[0]
      : undefined;
    if (topBucket?.base_rate && revMeesho > topBucket.base_rate + 1) {
      const expected = Number(topBucket.base_rate);
      const excess = revMeesho - expected;
      tickets.push({
        ...common, key: `${l.id}|rev`, fee: "Reverse shipping",
        claimKey: "reverse_shipping", ticket: null,
        weight: 0, zone: "",
        charged: revMeesho, expected, excess,
        slab: `above the top bucket (${topBucket.weight_from}\u2013${topBucket.weight_to} kg, ${rupees(expected)})`,
        title: `Reverse shipping overcharged on order ${formId} \u2014 ${rupees(excess)} above the published card`,
        body: [
          ...head,
          `Highest published bucket: ${topBucket.weight_from}\u2013${topBucket.weight_to} kg at ${rupees(expected)}`,
          `Reverse shipping fee charged: ${rupees(revMeesho)}`,
          `Difference: ${rupees(excess)}`,
        ].join("\n"),
      });
    }

    // Reverse shipping, where the file reported the weight and the zone.
    const weight = billableWeight(l.dead_weight, l.volumetric_weight);
    const rev = Math.abs(Number(l.return_charges ?? 0));
    if (weight && rev && l.shipping_zone) {
      const verdict = checkCharge(slabsOf("reverse_shipping"), {
        weight, value, zone: l.shipping_zone, charged: rev,
      });
      if (verdict && verdict.excess > 1) {
        tickets.push({
          ...common, key: `${l.id}|rev`, fee: "Reverse shipping", claimKey: "reverse_shipping", ticket: null,
          weight, zone: l.shipping_zone,
          charged: verdict.charged, expected: verdict.expected, excess: verdict.excess,
          slab: describeSlab(verdict.slab),
          title: `Reverse shipping overcharged on order ${formId} — ${rupees(verdict.excess)} above the ${l.sub_category} rate card`,
          body: [
            ...head,
            `Shipment weight: ${weight} kg (dead ${l.dead_weight ?? 0} kg, volumetric ${l.volumetric_weight ?? 0} kg)`,
            `Shipping zone: ${l.shipping_zone}`,
            "",
            `Published rate for this slab (${describeSlab(verdict.slab)}): ${rupees(verdict.expected)}`,
            `Reverse shipping fee charged: ${rupees(verdict.charged)}`,
            `Difference: ${rupees(verdict.excess)}`,
            "",
            "The reverse shipping fee charged on this return is above the rate published",
            `for ${l.sub_category} at this weight, order value and zone. Please review the charge`,
            "and credit the difference to the next settlement.",
          ].join("\n"),
        });
      }
    }

    // The fixed fee and the commission are only checked on a clean sale. On a
    // return both are partly charged and partly reversed, and the published
    // table does not say in what proportion, so a ticket there would be a
    // guess dressed as a finding.
    if (returned) continue;

    /*
     * Both cards are published per item, and the marketplace charges them per
     * unit: two of something is two fixed fees. Reading the band off the whole
     * line's value and comparing one card rate against the total made every
     * multi-quantity order look overcharged, and a few hundred tickets were
     * raised on orders that were billed correctly.
     */
    const units = Math.max(1, Math.round(Number(l.quantity ?? 1) || 1));
    const unitValue = value / units;
    const times = (n: number) => Math.round(n * units * 100) / 100;

    const fixed = Math.abs(Number(l.fixed_fee ?? 0));
    const fixedCard = valueBandFee(slabsOf("fixed_fee"), unitValue);
    const fixedDue = fixedCard ? times(fixedCard.expected) : 0;
    if (fixed && fixedCard && fixed - fixedDue > 1) {
      const excess = Math.round((fixed - fixedDue) * 100) / 100;
      tickets.push({
        ...common, key: `${l.id}|fixed`, fee: "Fixed fee", claimKey: "fixed_fee", ticket: null,
        weight: 0, zone: "",
        charged: fixed, expected: fixedDue, excess,
        slab: describeBand(fixedCard.slab),
        title: `Fixed fee overcharged on order ${formId} — ${rupees(excess)} above the ${l.sub_category} rate card`,
        body: [
          ...head,
          `Published fixed fee for ${describeBand(fixedCard.slab)}: ${rupees(fixedCard.expected)}`
            + (units > 1 ? ` per unit \u00d7 ${units} units = ${rupees(fixedDue)}` : ""),
          `Fixed fee charged: ${rupees(fixed)}`,
          `Difference: ${rupees(excess)}`,
          "",
          `The fixed fee charged on this order is above the rate published for ${l.sub_category}`,
          "at this order item value. Please review the charge and credit the difference",
          "to the next settlement.",
        ].join("\n"),
      });
    }

    const comm = Math.abs(Number(l.commission ?? 0));
    const commCard = valueBandFee(slabsOf("commission"), unitValue);
    const commDue = commCard ? times(commCard.expected) : 0;
    if (comm && commCard && comm - commDue > 1) {
      const excess = Math.round((comm - commDue) * 100) / 100;
      tickets.push({
        ...common, key: `${l.id}|comm`, fee: "Commission", claimKey: "commission", ticket: null,
        weight: 0, zone: "",
        charged: comm, expected: commDue, excess,
        slab: describeBand(commCard.slab),
        title: `Commission overcharged on order ${formId} — ${rupees(excess)} above the ${l.sub_category} rate card`,
        body: [
          ...head,
          `Published commission for ${describeBand(commCard.slab)}: ${rupees(commCard.expected)}`
            + (units > 1 ? ` per unit \u00d7 ${units} units = ${rupees(commDue)}` : ""),
          `Commission charged: ${rupees(comm)}`,
          `Difference: ${rupees(excess)}`,
          "",
          `The commission charged on this order is above the rate published for ${l.sub_category}`,
          "at this order item value. Please review the charge and credit the difference",
          "to the next settlement.",
        ].join("\n"),
      });
    }
  }
  return tickets;
}
