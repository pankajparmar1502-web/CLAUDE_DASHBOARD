import { ADVERTISEMENT_PERCENT, MAPPING_MARGIN_PERCENT, MARGIN_PERCENT, FIXED_COST, MARKETPLACE_FEE, FORWARD_SHIPPING, SHOP_MARGIN_PERCENT } from "@/lib/pricing";

/**
 * The rules a selling price is worked out by. Written here rather than only in
 * the code, because the price in the Listing Kit and the target in SKU Wise
 * Settlement both come out of them, and a number that cannot be explained is a
 * number nobody trusts.
 */
const RULES: { title: string; body: string }[] = [
  {
    title: "Flipkart mapping carries no advertisement",
    body: `A mapped listing sits on Flipkart's own listing, so we are not the ones paying for its advertising. The mapping price is worked out with ${ADVERTISEMENT_PERCENT}% advertisement removed — only on Flipkart, and only for a SKU marked as Mapping. Our own listings keep it.`,
  },
  {
    title: "Mapping margin is tighter",
    body: `An own listing aims for ${MARGIN_PERCENT}% margin. A mapped listing is sold against a competitor's price, not ours, so it works to ${MAPPING_MARGIN_PERCENT}% unless the category says otherwise.`,
  },
  {
    title: "Price is worked out, never stored",
    body: "Purchase cost, GST, transport, packaging from the recipe, the return burden from real dispatches, and a fixed cost of ₹" + FIXED_COST + " make the subtotal. Advertisement and margin are then taken out of the selling price, not added on top — which is why the two together have to stay under 100.",
  },
  {
    title: "A shop sale carries none of the marketplace's weight",
    body: `Sold across the counter there is no return to absorb, no advertising bought, no courier bag used and no marketplace fee deducted. The shop price is therefore the purchase cost, its GST, the fixed cost and the transport, with the shop margin on top \u2014 nothing else. That margin is set per category in the same place as the marketplace and mapping margins, because what a category can carry across the counter is its own decision; where a category has none set it is ${SHOP_MARGIN_PERCENT}%.`,
  },
  {
    title: "MRP is the selling price marked up",
    body: `MRP is what the buyer sees struck through, so it is built the way the buyer reaches the product: our selling price, plus \u20b9${MARKETPLACE_FEE} of marketplace fee, plus forward shipping for that weight (\u20b9${FORWARD_SHIPPING[0]!.charge} up to ${FORWARD_SHIPPING[0]!.uptoG} g, rising to \u20b9${FORWARD_SHIPPING[FORWARD_SHIPPING.length - 1]!.charge} above ${FORWARD_SHIPPING[FORWARD_SHIPPING.length - 2]!.uptoG} g). Rounded up to the next figure ending in 9, never down \u2014 a marketplace refuses a listing whose MRP sits below its price. Our own settlement shows only what the marketplace deducts from us, so these buyer-side figures are set by hand.`,
  },
  {
    title: "Changing a rule moves every price",
    body: "Nothing is recalculated and saved: prices are derived each time they are shown. So a change here shows up at once in the Listing Kit, the pricing breakdown and the settlement targets, including for past settlements.",
  },
];

export function PricingRules() {
  return (
    <div className="grid gap-x-8 gap-y-4 sm:grid-cols-2">
      {RULES.map((r) => (
        <div key={r.title}>
          <h4 className="text-[13px] font-semibold text-ink-900">{r.title}</h4>
          <p className="mt-1 text-[13px] leading-relaxed text-ink-600">{r.body}</p>
        </div>
      ))}
    </div>
  );
}
