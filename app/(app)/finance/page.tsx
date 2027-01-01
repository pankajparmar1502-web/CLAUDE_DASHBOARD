import { requireStaff } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { readAll, readAllByKey, readActiveState, readOrderFacts } from "@/lib/orders";
import { masterResolver, normSku, type Mapping } from "@/lib/sku";
import { packagingCost, type Material, type RecipeItem } from "@/lib/packaging";
import {
  calculatePricing, categoryMargin, categoryMargins, effectiveInput, mappingInput, shopPricing,
  settlementVsPrice, mappingSkuKeys, type PricingInput, type Cell,
} from "@/lib/pricing";
import { resolveRange, sinceDays, type RangeKey, dispatchDateFromPath } from "@/lib/ist";
import type { Overview } from "@/lib/finance-overview";
import { db } from "@/lib/db-facade";
import { FinanceView, type ExpenseRow, type SettlementFileRow, type PricingRow, type SkuSettlementRow, type PayoutSummaryRow } from "./finance-view";
import type { Transfer } from "@/lib/transfers";
import type { PurchaseSku } from "./purchase-dialog";

export const dynamic = "force-dynamic";

type SettlementLine = {
  kind: string | null;
  sku: string | null; ref: string | null; platform: string; firm: string;
  settlement: number; return_charges: number; commission: number; fixed_fee: number;
  collection_fee: number; shipping: number; ads: number;
  tax: number; recovery: number; compensation: number; other: number;
  payment_date: string | null;
  status: string | null; return_type: string | null; quantity: number | null;
  sale: number; sale_return: number;
};

/**
 * Why money left on this line, in the words the file gives.
 *
 * Flipkart writes an Item Return Status and Meesho a status of its own; both
 * say plainly whether the parcel came back, is coming back, or is gone. When
 * neither says anything the charges themselves tell the story.
 */
function reasonOf(l: SettlementLine, value: number): string {
  if (value > 0) return creditOf(l);
  if (l.kind === "ads") return "Ads campaign";
  if (l.kind === "fines") return "Platform fine";
  const s = (l.status ?? "").trim();
  const k = s.toLowerCase();

  // Flipkart. Return Type says whose return it is, Item Return Status how far
  // it has got. Reading the status alone had every return filed as an RTO,
  // including the ones Flipkart's own panel calls RVP / Customer Return.
  const t = (l.return_type ?? "").trim().toLowerCase();
  if (t && t !== "na") {
    const whose = t.startsWith("logistics") ? "RTO" : "Customer return";
    if (/^don.{0,4}t expect/.test(k)) return `${whose} \u00b7 not coming back`;
    if (k === "expect product") return `${whose} \u00b7 coming back`;
    if (k === "product delivered") return `${whose} \u00b7 back with us`;
    return whose;
  }

  if (s) {
    // Meesho says it in one word.
    if (k === "rto") return "RTO";
    if (k === "return") return "Customer return";
    if (k === "exchange") return "Exchange";
    if (/^don.{0,4}t expect/.test(k)) return "Returned \u00b7 not coming back";
    if (k === "expect product") return "Returned \u00b7 coming back";
    if (k === "product delivered") return "Returned \u00b7 back with us";
    return s.replace(/_/g, " ").toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());
  }
  if (Number(l.sale_return ?? 0) < 0) return "Refunded";
  if (Number(l.return_charges ?? 0) < 0) return "Return shipping";
  if (Number(l.recovery ?? 0) < 0) return "Affiliate fee";
  return "Fees above the sale";
}

/**
 * Why money came in. A plain sale is most of it, but the files also credit
 * offers back, pay compensation for a damaged or lost parcel, and now and
 * then reverse a fine or an ad charge.
 */
function creditOf(l: SettlementLine): string {
  if (l.kind === "ads") return "Ads refunded";
  if (l.kind === "fines") return "Fine reversed";
  if (Number(l.compensation ?? 0) > 0) return "Compensation";
  if (Number(l.sale ?? 0) > 0) {
    return Number(l.sale_return ?? 0) < 0 ? "Sale, part returned" : "Sale";
  }
  if (Number(l.other ?? 0) > 0) return "Offer adjustment";
  if (Number(l.recovery ?? 0) > 0) return "Affiliate fee reversed";
  if (Number(l.sale_return ?? 0) > 0) return "Refund reversed";
  return "Other credit";
}

type Search = { range?: string; from?: string; to?: string; tab?: string };

export default async function FinancePage({ searchParams }: { searchParams: Promise<Search> }) {
  await requireStaff();
  const sp = await searchParams;
  const rangeKey = (sp.range as RangeKey) || "month";
  const { from, to } = resolveRange(rangeKey, sp.from, sp.to);


  const supabase = await createClient();

  /*
   * The overview's figures, summed in the database.
   *
   * Thirty-odd thousand settlement rows cannot be added up in the browser on
   * every filter change, and summing them in two places would let the cards
   * and the tables disagree.
   */
  const overview = await db().rpc<Overview>("finance_overview", { p_from: from, p_to: to });
  const [expenses, files, lines, returnCharged, masters, mappings, flipkartListed, pricingRows, marginRows, materials, recipesRaw, orders, active] =
    await Promise.all([
      readAll<ExpenseRow>((a, b) =>
        supabase.from("expenses").select("id,expense_date,firm,category,sub_category,amount,payment_mode,paid_to,bill_number,remark,status,entered_by,source")
          .gte("expense_date", from).lte("expense_date", to).order("expense_date", { ascending: false }).range(a, b)),
      readAll<SettlementFileRow>((a, b) =>
        supabase.from("settlement_files").select("platform,firm,line_count").order("drive_file_id").range(a, b)),
      // Everything settled inside the chosen range. Three of the four passes
      // below discard anything outside it anyway, so reading the other 44,000
      // lines only to skip them was most of this page's wait.
      readAllByKey<SettlementLine & { id: string }>((after, limit) =>
        supabase.from("settlement_lines").select(
          "id,kind,sku,ref,platform,firm,settlement,return_charges,commission,fixed_fee,collection_fee,shipping,ads,tax,recovery,compensation,other,payment_date,status,return_type,quantity,sale,sale_return",
        ).gte("payment_date", from).lte("payment_date", to)
          .gt("id", after).order("id").limit(limit)),
      // The one figure that needs all of history: the average return charge a
      // platform levies. Only lines that carry such a charge can inform it.
      readAllByKey<{ id: string; platform: string | null; return_charges: number | null }>((after, limit) =>
        supabase.from("settlement_lines").select("id,platform,return_charges")
          .not("return_charges", "is", null).neq("return_charges", 0)
          // An average does not need years of it, and reading further back
          // changes the figure by nothing anyone would notice.
          .gte("payment_date", sinceDays(365))
          .gt("id", after).order("id").limit(limit)),
      readAll<{ code: string; category: string; shop_only: boolean; product_group: string | null }>((a, b) =>
        supabase.from("master_skus").select("code,category,shop_only,product_group").order("code").range(a, b)),
      readAll<Mapping>((a, b) => supabase.from("sku_mappings").select("raw_sku,master_code,flipkart_mapping").order("raw_sku").range(a, b)),
      readAll<{ sku: string; mapping: boolean }>((a, b) =>
        supabase.from("flipkart_listing_skus").select("sku,mapping").eq("mapping", true).order("firm").order("sku").range(a, b)),
      readAll<PricingInput>((a, b) =>
        supabase.from("sku_pricing").select("sku,purchase_cost,hsn_code,gst_percent,fixed_cost,transport_cost,advertisement_percent,margin_percent,purchase_rate_per_kg").order("sku").range(a, b)),
      readAll<{ category: string; margin_percent: number; mapping_margin_percent: number; shop_margin_percent: number }>((a, b) =>
        supabase.from("category_margins").select("category,margin_percent,mapping_margin_percent,shop_margin_percent").order("category").range(a, b)),
      readAll<Material>((a, b) =>
        supabase.from("packaging_materials").select("id,kind,size,rate,pricing_mode,purchase_price,pieces_per_kg,roll_width_cm,roll_length_m,bag_size").order("id").range(a, b)),
      readAll<{ sku: string; items: unknown }>((a, b) => supabase.from("packaging_recipes").select("sku,items").order("sku").range(a, b)),
      readOrderFacts(),
      readActiveState(),
    ]);

  const toMaster = masterResolver(mappings, masters.map((m) => m.code));
  const margins = categoryMargins(marginRows);
  const inputBySku = new Map(pricingRows.map((p) => [p.sku, p]));
  const categoryOf = new Map(masters.map((m) => [m.code, m.category]));

  const recipes = new Map<string, RecipeItem[]>();
  for (const r of recipesRaw) recipes.set(r.sku, Array.isArray(r.items) ? (r.items as RecipeItem[]) : []);
  const packagingFor = (sku: string, platform: "meesho" | "flipkart") => {
    const items = recipes.get(sku);
    return items && items.length ? packagingCost(items, materials, platform) : null;
  };

  // Lifetime dispatches and customer returns feed the return burden in the price.
  const live = orders.filter((o) => !active.excluded.has(o.id));
  const dispatches = new Map<string, number>();
  for (const o of live) {
    if (!dispatchDateFromPath(o.drive_path)) continue;
    const master = toMaster(o.sku);
    if (!master) continue;
    const key = `${master}|${(o.marketplace ?? "").toLowerCase()}`;
    dispatches.set(key, (dispatches.get(key) ?? 0) + 1);
  }
  const byId = new Map(orders.map((o) => [o.id, o]));
  const custReturns = new Map<string, number>();
  for (const r of active.returns) {
    if (r.return_type !== "CUSTOMER_RETURN") continue;
    const o = byId.get(r.order_id);
    const master = toMaster(o?.sku);
    if (!master) continue;
    const key = `${master}|${(o?.marketplace ?? "").toLowerCase()}`;
    custReturns.set(key, (custReturns.get(key) ?? 0) + 1);
  }

  /**
   * Average cost of a charged return, per platform, from every settlement
   * sheet rather than the chosen range. This feeds the price, and a price that
   * moved every time someone looked at a different week would be useless — a
   * return rate needs history behind it.
   */
  const platformReturnCost = new Map<string, { total: number; n: number }>();
  for (const l of returnCharged) {
    const charge = Math.abs(Number(l.return_charges ?? 0));
    if (charge <= 0) continue;
    const key = (l.platform ?? "").toLowerCase();
    const e = platformReturnCost.get(key) ?? { total: 0, n: 0 };
    e.total += charge; e.n++;
    platformReturnCost.set(key, e);
  }
  const averageReturnCost = (platform: string) => {
    const e = platformReturnCost.get(platform.toLowerCase());
    return e && e.n ? e.total / e.n : null;
  };

  const priceFor = (sku: string, platform: "Meesho" | "Flipkart", mapping: boolean): number | null => {
    const saved = inputBySku.get(sku);
    if (!saved) return null;
    const category = categoryOf.get(sku) ?? "";
    const base = effectiveInput(saved, category);
    const rule = categoryMargin(margins, category);
    const input = mapping && platform === "Flipkart" ? mappingInput(base, rule.mapping) : base;
    const key = `${sku}|${platform.toLowerCase()}`;
    return calculatePricing(input, packagingFor(sku, platform.toLowerCase() as "meesho" | "flipkart"), {
      dispatches: dispatches.get(key) ?? 0,
      customerReturns: custReturns.get(key) ?? 0,
      averageReturnCost: averageReturnCost(platform),
    }).sellingPrice;
  };

  /**
   * What one unit of this SKU costs us, all in: the goods, GST on them, the
   * flat ten rupees, transport, packaging, and the share of returns this SKU
   * earns. It is the same figure the target price is built on, before any
   * margin or advertising is added, so the two always agree.
   *
   * Advertising is deliberately not in it. The marketplaces bill advertising
   * per campaign, not per unit, so it never reaches a SKU's settlement line.
   */
  const costFor = (sku: string, platform: "Meesho" | "Flipkart"): number | null => {
    const saved = inputBySku.get(sku);
    if (!saved) return null;
    const category = categoryOf.get(sku) ?? "";
    const key = `${sku}|${platform.toLowerCase()}`;
    return calculatePricing(effectiveInput(saved, category),
      packagingFor(sku, platform.toLowerCase() as "meesho" | "flipkart"), {
        dispatches: dispatches.get(key) ?? 0,
        customerReturns: custReturns.get(key) ?? 0,
        averageReturnCost: averageReturnCost(platform),
      }).subtotal;
  };

  /**
   * Settlement components for the chosen range, grouped by account. Grouping
   * here rather than on the screen keeps tens of thousands of lines on the
   * server; the screen only needs to add a few dozen rows together.
   *
   * Signs are left exactly as the marketplace reported them: a deduction is
   * already negative in the file, so nothing is flipped on the way through.
   */
  const payoutGroups = (() => {
    type Group = {
      platform: string; firm: string; lines: number; orders: number;
      settlement: number; commission: number; fixed_fee: number; collection_fee: number;
      shipping: number; return_charges: number; ads: number;
      tax: number; recovery: number; fines: number; compensation: number; other: number;
    };
    const map = new Map<string, Group>();
    const refs = new Map<string, Set<string>>();

    for (const l of lines) {
      const day = l.payment_date?.slice(0, 10);
      if (!day || day < from || day > to) continue;
      const platform = l.platform || "Unknown";
      const firm = l.firm || "Unassigned";
      const key = `${platform}|${firm}`;
      const g = map.get(key) ?? {
        platform, firm, lines: 0, orders: 0,
        settlement: 0, commission: 0, fixed_fee: 0, collection_fee: 0, shipping: 0, return_charges: 0,
        ads: 0, tax: 0, recovery: 0, fines: 0, compensation: 0, other: 0,
      };
      g.lines += 1;
      g.settlement += Number(l.settlement ?? 0);
      g.commission += Number(l.commission ?? 0);
      // Flipkart's fee is mostly a flat charge by weight slab rather than a
      // percentage, so the two are never summed back together.
      g.fixed_fee += Number(l.fixed_fee ?? 0);
      g.collection_fee += Number(l.collection_fee ?? 0);
      // Meesho levies no commission: its whole cut arrives as a shipping and
      // collection fee, so leaving this column unread hid half the real bill.
      g.shipping += Number(l.shipping ?? 0);
      g.return_charges += Number(l.return_charges ?? 0);
      g.ads += Number(l.ads ?? 0);
      g.tax += Number(l.tax ?? 0);
      // A Flipkart penalty is carried in the recovery column too, but it is a
      // fine on the account rather than money clawed back from an order, so the
      // two are counted apart.
      if (l.kind === "fines") g.fines += Number(l.recovery ?? 0);
      else g.recovery += Number(l.recovery ?? 0);
      g.compensation += Number(l.compensation ?? 0);
      g.other += Number(l.other ?? 0);
      map.set(key, g);

      if (l.ref) {
        const seen = refs.get(key) ?? new Set<string>();
        seen.add(l.ref);
        refs.set(key, seen);
      }
    }

    for (const [key, g] of map) g.orders = refs.get(key)?.size ?? 0;
    return [...map.values()].sort((a, b) => b.settlement - a.settlement);
  })();

  /**
   * What each payout card is actually made of, order by order, biggest first.
   *
   * A card alone says how much; this says of what. One row is one order, with
   * the SKUs it carried, so a figure can be traced back to the parcel that
   * caused it. Advertising and fines belong to no order, so those fall back to
   * the day they were paid, which is the only handle they have.
   */
  const payoutDetail = (() => {
    const parts = {
      settlement: (l: SettlementLine) => Number(l.settlement ?? 0),
      // The screen shows these as one fee, so the orders behind it must agree.
      commission: (l: SettlementLine) => Number(l.commission ?? 0) + Number(l.fixed_fee ?? 0),
      collection_fee: (l: SettlementLine) => Number(l.collection_fee ?? 0),
      shipping: (l: SettlementLine) => Number(l.shipping ?? 0),
      return_charges: (l: SettlementLine) => Number(l.return_charges ?? 0),
      ads: (l: SettlementLine) => Number(l.ads ?? 0),
      // A fine arrives in the recovery column on a row of its own, so the two
      // read the same field and each takes only the rows that are its own.
      recovery: (l: SettlementLine) => (l.kind === "fines" ? 0 : Number(l.recovery ?? 0)),
      fines: (l: SettlementLine) => (l.kind === "fines" ? Number(l.recovery ?? 0) : 0),
      compensation: (l: SettlementLine) => Number(l.compensation ?? 0),
    };

    // Only the Orders sheet is keyed on an order. Meesho bills advertising
    // against a campaign id and Flipkart fines against a transaction id, and
    // those ids repeat across months - one campaign gathered 76 rows over three
    // months - so a bare number in the Order column read as a single enormous
    // order. The reference is kept, with a word in front of it saying what it is.
    const NOT_AN_ORDER: Record<string, string> = {
      ads: "Ads campaign", fines: "Fine", recovery: "Affiliate fee",
      services: "Service", rebate: "Rebate",
    };

    type Row = { order: string; skus: Set<string>; kinds: Set<string>; reasons: Map<string, number>; day: string; firm: string; platform: string; account: string; value: number; lines: number; units: number };
    const out: Record<string, { order: string; sku: string; units: number; reason: string; reasonKey: string; day: string; firm: string; platform: string; account: string; value: number; lines: number }[]> = {};
    // Counted over every order, not just the ones the panel lists. The table
    // shows the largest few thousand; the chips above it must still add up to
    // the card, or the screen contradicts itself.
    const summary: Record<string, PayoutSummaryRow[]> = {};

    for (const [part, read] of Object.entries(parts)) {
      const m = new Map<string, Row>();
      for (const l of lines) {
        const day = l.payment_date?.slice(0, 10);
        if (!day || day < from || day > to) continue;
        const value = read(l);
        if (!value) continue;
        const order = l.ref?.trim() || `(no order) ${day}`;
        const e = m.get(order) ?? {
          order, skus: new Set<string>(), kinds: new Set<string>(), reasons: new Map<string, number>(), day,
          firm: l.firm || "Unassigned", platform: l.platform || "Unknown",
          account: `${l.firm || "Unassigned"} \u00b7 ${l.platform || "Unknown"}`,
          value: 0, lines: 0, units: 0,
        };
        if (l.sku?.trim()) e.skus.add(l.sku.trim());
        e.kinds.add(l.kind ?? "order");
        // The largest count on any one line, not the sum: a sale and the refund
        // that reverses it both carry the same eight units.
        e.units = Math.max(e.units, Number(l.quantity ?? 0));
        // Both directions are explained now: money out by what took it, money
        // in by what paid it.
        if (value) {
          const why = reasonOf(l, value);
          e.reasons.set(why, (e.reasons.get(why) ?? 0) + value);
        }
        e.value += value;
        e.lines += 1;
        // The last day the order was paid on is the one worth showing.
        if (day > e.day) e.day = day;
        m.set(order, e);
      }

      const shape = (r: Row) => {
        const list = [...r.skus];
        const sku = list.length === 0 ? "\u2014"
          : list.length === 1 ? list[0]
          : `${list[0]} +${list.length - 1} more`;
        const kinds = [...r.kinds];
        const label = kinds.length === 1 && kinds[0] ? NOT_AN_ORDER[kinds[0]] : undefined;
        // The heaviest reason in the direction the row ran is the one it is
        // filed under; any others are noted but change no chip.
        const why = [...r.reasons.entries()]
          .sort((a, b) => (r.value < 0 ? a[1] - b[1] : b[1] - a[1]));
        const reasonKey = why[0]?.[0] ?? "";
        const reason = !reasonKey ? ""
          : why.length === 1 ? reasonKey
          : `${reasonKey} +${why.length - 1}`;
        return {
          order: label ? `${label} ${r.order}` : r.order,
          sku, units: r.units, reason, reasonKey, day: r.day, firm: r.firm, platform: r.platform,
          account: r.account, value: r.value, lines: r.lines,
        };
      };

      // Biggest money first, whichever way it ran.
      const rows = [...m.values()].sort((a, b) => Math.abs(b.value) - Math.abs(a.value));

      const buckets = new Map<string, PayoutSummaryRow>();
      for (const r of rows) {
        const key = `${r.firm}|${r.platform}`;
        const b = buckets.get(key) ?? {
          firm: r.firm, platform: r.platform,
          plus: 0, plusRows: 0, minus: 0, minusRows: 0, reasons: [], credits: [],
        };
        if (r.value > 0) { b.plus += r.value; b.plusRows += 1; }
        if (r.value < 0) { b.minus += r.value; b.minusRows += 1; }
        if (r.value) {
          const why = [...r.reasons.entries()]
            .sort((a, c) => (r.value < 0 ? a[1] - c[1] : c[1] - a[1]))[0]?.[0] ?? "";
          if (why) {
            const into = r.value < 0 ? b.reasons : b.credits;
            const hit = into.find((x) => x.reason === why);
            if (hit) { hit.total += r.value; hit.rows += 1; }
            else into.push({ reason: why, total: r.value, rows: 1 });
          }
        }
        buckets.set(key, b);
      }
      summary[part] = [...buckets.values()];
      // Generous, so the panel's search has the whole of a normal month to look
      // through even once the firm and platform pickers have narrowed it; a
      // wider range falls back to the largest and says so. A month runs to
      // about 2,700 references across every firm, so this holds most of one.
      const TOP = 2500;
      if (rows.length > TOP) {
        // Every order that took money is listed, however small, because those
        // are the ones a reason chip is for: filtering to "Customer return"
        // and finding a third of them missing is worse than a longer page.
        // The cut only ever falls on the smaller orders that paid us.
        const head = rows.slice(0, TOP);
        const kept = new Set(head);
        const alsoNegative = rows.slice(TOP).filter((r) => r.value < 0);
        alsoNegative.forEach((r) => kept.add(r));
        const rest = rows.slice(TOP).filter((r) => !kept.has(r));
        const listed = [...head, ...alsoNegative]
          .sort((a, b) => Math.abs(b.value) - Math.abs(a.value));
        out[part] = [...listed.map(shape), {
          order: `Everything else (${rest.length} orders)`, sku: "\u2014", units: 0, reason: "", reasonKey: "", day: "",
          firm: "", platform: "", account: "",
          value: rest.reduce((a, r) => a + r.value, 0),
          lines: rest.reduce((a, r) => a + r.lines, 0),
        }];
      } else {
        out[part] = rows.map(shape);
      }

    }
    return { out, summary };
  })();

  const pricing: PricingRow[] = masters.map((m) => {
    const saved = inputBySku.get(m.code);
    const rule = categoryMargin(margins, m.category);
    const base = saved ? effectiveInput(saved, m.category) : null;
    const key = (p: string) => `${m.code}|${p}`;
    const meeshoBreak = base ? calculatePricing(base, packagingFor(m.code, "meesho"), {
      dispatches: dispatches.get(key("meesho")) ?? 0,
      customerReturns: custReturns.get(key("meesho")) ?? 0,
      averageReturnCost: averageReturnCost("meesho"),
    }) : null;
    const flipkartBreak = base ? calculatePricing(base, packagingFor(m.code, "flipkart"), {
      dispatches: dispatches.get(key("flipkart")) ?? 0,
      customerReturns: custReturns.get(key("flipkart")) ?? 0,
      averageReturnCost: averageReturnCost("flipkart"),
    }) : null;
    return {
      sku: m.code, category: m.category, shopOnly: m.shop_only,
      product: m.product_group,
      saved: !!saved,
      purchase: base?.purchase_cost ?? null,
      hsn: base?.hsn_code ?? "",
      gstPercent: base?.gst_percent ?? null,
      transport: base?.transport_cost ?? null,
      adPercent: base?.advertisement_percent ?? null,
      marginPercent: base?.margin_percent ?? null,
      mappingMargin: rule.mapping,
      shopMargin: rule.shop,
      packagingMeesho: packagingFor(m.code, "meesho"),
      packagingFlipkart: packagingFor(m.code, "flipkart"),
      // Across the counter: no return burden, no advertising, no courier bag,
      // no marketplace cut.
      shopPrice: base ? shopPricing(base, rule.shop).sellingPrice : null,
      meeshoPrice: meeshoBreak?.sellingPrice ?? null,
      flipkartPrice: flipkartBreak?.sellingPrice ?? null,
      mappingPrice: base ? priceFor(m.code, "Flipkart", true) : null,
      returnBurden: meeshoBreak?.returnBurden ?? null,
    };
  });

  // Settlement received per merged SKU, split by own listing and mapped listing.
  /**
   * Which listings settle at Flipkart's mapping margin rather than our own.
   *
   * The switch on the Merged tab is the first source, but it can only exist on
   * a merged SKU — and the imported Flipkart listing sheet also marks SKUs that
   * are a Master code in their own right, or not merged yet. Merging one also
   * creates a fresh row whose switch starts off. Reading the sheet alongside
   * the switch keeps all of them on the mapping margin instead of silently
   * comparing them against the own-listing price.
   */
  const mapped = mappingSkuKeys(mappings);
  for (const f of flipkartListed) mapped.add(normSku(f.sku));
  /**
   * Settlement against the target price, for the chosen range only.
   *
   * The range reads the payment date, which is the day the money arrived, not
   * the day the parcel went out — a settlement file pays for dispatches from
   * weeks earlier, so those are the two different questions and this screen
   * answers the first.
   */
  const cells = new Map<string, { own: Cell; mapped: Cell; master: string; platform: string; sku: string }>();
  for (const l of lines) {
    const day = l.payment_date?.slice(0, 10);
    if (!day || day < from || day > to) continue;
    if (!l.sku) continue;
    // Only lines the platform actually paid out on. A return arrives as its own
    // negative line and a cancelled one as a zero: counting either as a unit
    // sold would drag the average towards a number that is neither what a sale
    // fetches nor what a return costs, and the gap against the target price
    // would then look like a shortfall on every sale.
    if (Number(l.settlement ?? 0) <= 0) continue;
    const master = toMaster(l.sku);
    if (!master) continue;
    const platform = (l.platform ?? "").toLowerCase() === "flipkart" ? "Flipkart" : "Meesho";
    const isMapping = mapped.has(normSku(l.sku));
    const key = `${master}|${l.sku}|${platform}`;
    const e = cells.get(key) ?? { own: { units: 0, total: 0 }, mapped: { units: 0, total: 0 }, master, platform, sku: l.sku };
    const bucket = isMapping && platform === "Flipkart" ? e.mapped : e.own;
    bucket.units += 1;
    bucket.total += Number(l.settlement ?? 0);
    cells.set(key, e);
  }

  /**
   * Average received per delivered unit, by firm and by marketplace.
   *
   * Only lines the platform actually paid out on count, and one such line is
   * one delivered unit. Returns and RTOs arrive as negative lines and are left
   * out rather than subtracted — mixing them in would drag the average towards
   * a number that is neither what a sale fetches nor what a return costs.
   */
  type Tally = { units: number; total: number; refs: Set<string> };
  const delivered = (() => {
    const byFirm = new Map<string, Tally>();
    const byPlatform = new Map<string, Tally>();
    const add = (m: Map<string, Tally>, key: string, amount: number, ref: string | null) => {
      const e = m.get(key) ?? { units: 0, total: 0, refs: new Set<string>() };
      e.units += 1;
      e.total += amount;
      // An order can be paid over several lines, so orders are counted by their
      // reference rather than by line.
      if (ref) e.refs.add(ref);
      m.set(key, e);
    };

    for (const l of lines) {
      const day = l.payment_date?.slice(0, 10);
      if (!day || day < from || day > to) continue;
      const amount = Number(l.settlement ?? 0);
      if (amount <= 0) continue;
      add(byFirm, l.firm || "Unassigned", amount, l.ref);
      add(byPlatform, l.platform || "Unknown", amount, l.ref);
    }

    const shape = (m: Map<string, Tally>) =>
      [...m.entries()]
        .map(([name, v]) => ({
          name, units: v.units, total: v.total,
          avg: v.units ? v.total / v.units : 0,
          orders: v.refs.size,
          perOrder: v.refs.size ? v.total / v.refs.size : 0,
        }))
        .sort((a, b) => b.units - a.units);

    return { firms: shape(byFirm), platforms: shape(byPlatform) };
  })();

  const skuSettlement: SkuSettlementRow[] = [];
  for (const e of cells.values()) {
    const ownPrice = priceFor(e.master, e.platform as "Meesho" | "Flipkart", false);
    const mappingPrice = priceFor(e.master, e.platform as "Meesho" | "Flipkart", true);
    const gap = settlementVsPrice(e.own, e.mapped, ownPrice, mappingPrice);
    if (!gap) continue;
    const cost = costFor(e.master, e.platform as "Meesho" | "Flipkart");
    skuSettlement.push({
      master: e.master, sku: e.sku, platform: e.platform,
      mapping: e.mapped.units > 0, units: gap.units,
      target: gap.price, received: gap.received, receivedPerUnit: gap.receivedPerUnit,
      perUnit: gap.perUnit, total: gap.total, ok: gap.ok,
      cost, code: cost === null ? null : Math.round((gap.receivedPerUnit - cost) * 100) / 100,
    });
  }
  skuSettlement.sort((a, b) => b.total - a.total);

  // How far the payment files go, whatever range is on screen. The two
  // marketplaces pay on different days, so one date for both would be wrong
  // for at least one of them.
  // Every transfer, not just the ones in range: a debt from last month is
  // still owed today, and a balance that changes with the date picker is not
  // a balance.
  const { data: transfersRaw } = await supabase.from("firm_transfers")
    .select("id,transfer_date,from_firm,to_firm,amount,note,payment_mode,status,entered_by")
    .order("transfer_date", { ascending: false }).limit(1000);
  const transfers = (transfersRaw ?? []) as unknown as Transfer[];

  // Which SKUs a purchase may name, and which of them anyone is counting yet.
  const { data: trackedLinks } = await supabase.from("inventory_sku_links").select("sku");
  const tracked = new Set(((trackedLinks ?? []) as { sku: string }[]).map((l) => l.sku));
  // Groups come first: loose stock is what actually arrives, and the sizes
  // are cut from it afterwards.
  // A group counts as tracked when any of its sizes already draws on an
  // inventory item: the links live on the sizes, never on the group's own name.
  const groups = new Map<string, { sizes: number; tracked: boolean }>();
  for (const m of masters) {
    if (!m.product_group) continue;
    const seen = groups.get(m.product_group) ?? { sizes: 0, tracked: false };
    groups.set(m.product_group, {
      sizes: seen.sizes + 1,
      tracked: seen.tracked || tracked.has(m.code),
    });
  }

  const purchaseSkus: PurchaseSku[] = [
    ...[...groups.entries()]
      .filter(([, g]) => g.sizes > 1)
      .map(([code, g]) => ({ code, tracked: g.tracked, group: true, sizes: g.sizes })),
    ...masters.map((m) => ({ code: m.code, tracked: tracked.has(m.code), group: false, sizes: 0 })),
  ].sort((a, b) => a.code.localeCompare(b.code));

  const syncedTill: { platform: string; date: string }[] = [];
  for (const platform of ["Flipkart", "Meesho"]) {
    const { data } = await supabase.from("settlement_lines")
      .select("payment_date").eq("platform", platform)
      .not("payment_date", "is", null)
      .order("payment_date", { ascending: false }).limit(1);
    const date = (data?.[0] as { payment_date?: string } | undefined)?.payment_date;
    if (date) syncedTill.push({ platform, date });
  }

  return (
    <FinanceView
      syncedTill={syncedTill}
      transfers={transfers}
      purchaseSkus={purchaseSkus}
      rangeKey={rangeKey} from={from} to={to} initialTab={sp.tab ?? "overview"}
      overview={(overview.data ?? null) as Overview | null}
      expenses={expenses}
      files={files}
      payout={payoutGroups}
      payoutDetail={payoutDetail.out}
      payoutSummary={payoutDetail.summary}
      pricing={pricing}
      skuSettlement={skuSettlement}
      delivered={delivered}
      categories={[...new Set(masters.map((m) => m.category))].sort()}
      margins={[...margins.entries()].map(([k, v]) => ({ category: k, margin: v.margin, mapping: v.mapping }))}
    />
  );
}
