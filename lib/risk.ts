// Pure normalisation and risk scoring. Never declares fraud - it flags patterns
// for a human to review. Output is advisory only: GREEN / YELLOW / RED.
export type RiskRules = {
  yellow: number; red: number;
  sameAddress: number; sameAddressExtra: number;
  sameNamePin: number; sameNameElsewhere: number;
  codPoints: number; codMultiple: number;
  highQty: number; highQtyThreshold: number;
  duplicateOrder: number; sameAwb: number; multipleAwb: number; sameSkuAddress: number;
  incomplete: number; addressSimilarity: number; windowDays: number;
  /** Points when one split order sends many units of a product to an address. */
  splitBulk: number; splitBulkThreshold: number;
};

export const DEFAULT_RULES: RiskRules = {
  yellow: 45, red: 60,
  sameAddress: 25, sameAddressExtra: 10,
  sameNamePin: 20, sameNameElsewhere: 10,
  codPoints: 10, codMultiple: 15,
  highQty: 15, highQtyThreshold: 3,
  duplicateOrder: 40, sameAwb: 40, multipleAwb: 45, sameSkuAddress: 15,
  incomplete: 10, addressSimilarity: 0.75, windowDays: 30,
  splitBulk: 20, splitBulkThreshold: 5,
};

export const RULE_LABELS: Record<keyof RiskRules, string> = {
  yellow: "Score needed for REVIEW (yellow)",
  red: "Score needed for HIGH RISK (red)",
  sameAddress: "Points: another order to the same address",
  sameAddressExtra: "Points: each further order to the same address",
  sameNamePin: "Points: same customer name in the same pincode",
  sameNameElsewhere: "Points: same name at a different address",
  codPoints: "Points: cash on delivery",
  codMultiple: "Points: several COD orders to one address",
  highQty: "Points: high quantity in one order",
  highQtyThreshold: "Quantity counted as high",
  duplicateOrder: "Points: same order number seen in several PDFs",
  sameAwb: "Points: tracking number shared with another order",
  multipleAwb: "Points: one order number sent on several tracking numbers",
  sameSkuAddress: "Points: same product ordered again to the same address",
  splitBulk: "Points: many units of one product in a single split order",
  splitBulkThreshold: "Units counted as many, in a split order",
  incomplete: "Points: name or pincode missing from label",
  addressSimilarity: "Address match strictness (0.5-1.0)",
  windowDays: "Days of history to compare",
};

export function mergeRules(r: unknown): RiskRules {
  return { ...DEFAULT_RULES, ...((r as Partial<RiskRules>) ?? {}) };
}

const ABBR: Record<string, string> = {
  rd: "road", "rd.": "road", st: "street", nr: "near", opp: "opposite", apt: "apartment",
  appt: "apartment", bldg: "building", flr: "floor", no: "", h: "house", hno: "house",
  ngr: "nagar", colony: "colony", soc: "society",
};
const STOP = new Set(["near", "opposite", "behind", "the", "and", "of", "in", "at", "india", "dist", "ta", "po", "ps", "via", "house", "floor", "ground", "lane"]);

export function normName(n: string | null | undefined): string | null {
  if (!n) return null;
  const s = n.toLowerCase().replace(/[^a-z\s]/g, " ").replace(/\b(mr|mrs|ms|dr|shri|smt)\b/g, " ").replace(/\s+/g, " ").trim();
  return s || null;
}

export function addressTokens(a: string | null | undefined): string[] {
  if (!a) return [];
  const words = a.toLowerCase().replace(/[^a-z0-9\s]/g, " ").split(/\s+/).filter(Boolean);
  const out = new Set<string>();
  for (const w of words) {
    const m = ABBR[w] ?? w;
    if (!m || STOP.has(m) || m.length < 2) continue;
    out.add(m);
  }
  return [...out].sort();
}

export function normAddress(a: string | null | undefined): string | null {
  const t = addressTokens(a);
  return t.length ? t.join(" ") : null;
}

export function addressKey(a: string | null | undefined, pincode: string | null | undefined): string | null {
  const n = normAddress(a);
  if (!n || !pincode) return null;
  return `${pincode}|${n}`;
}

function jaccard(a: string[], b: string[]): number {
  if (!a.length || !b.length) return 0;
  const sb = new Set(b);
  let inter = 0;
  for (const x of a) if (sb.has(x)) inter++;
  return inter / (a.length + b.length - inter);
}

export type ScoreOrder = {
  id: string; order_number: string; awb: string | null; payment: string;
  name_norm: string | null; address_norm: string | null; pincode: string | null;
  sku: string | null; quantity: number; seen_count: number; customer_name: string | null;
  /** Distinct tracking numbers recorded against this order number. */
  parcels?: number;
  /**
   * Distinct item-and-seller combinations across those parcels.
   *
   * More than one means the parcels hold different things: a marketplace order
   * id covers the whole cart, so one customer buying a 6-inch and an 8-inch pot
   * gets one order id, two shipments and two labels. That is not a repeat
   * dispatch, and scoring it as one made a routine two-item order the highest
   * risk on the screen.
   */
  parcelVariants?: number;
};

export type ScoreResult = {
  id: string; order_number: string; risk_score: number;
  risk_level: "GREEN" | "YELLOW" | "RED"; risk_reasons: string[]; cluster_key: string | null;
};

/** The reason text that marks one order number sent on several tracking numbers. */
export const DUPLICATE_DISPATCH = "different tracking numbers";
export const isDuplicateDispatch = (reasons: readonly string[] | null | undefined) =>
  (reasons ?? []).some((x) => x.includes(DUPLICATE_DISPATCH));

export function scoreOrders(orders: ScoreOrder[], rules: RiskRules): { results: ScoreResult[]; clusters: Map<string, string[]> } {
  const n = orders.length;
  const parent = orders.map((_, i) => i);
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i]!)));
  const union = (a: number, b: number) => { const ra = find(a), rb = find(b); if (ra !== rb) parent[ra] = rb; };

  const tokens = orders.map((o) => (o.address_norm ? o.address_norm.split(" ") : []));
  const sameAddr: number[][] = orders.map(() => []);
  const byPin = new Map<string, number[]>();
  orders.forEach((o, i) => { if (o.pincode) { const l = byPin.get(o.pincode) ?? []; l.push(i); byPin.set(o.pincode, l); } });
  for (const idxs of byPin.values()) {
    for (let x = 0; x < idxs.length; x++) for (let y = x + 1; y < idxs.length; y++) {
      const i = idxs[x]!, j = idxs[y]!;
      if (jaccard(tokens[i]!, tokens[j]!) >= rules.addressSimilarity) { sameAddr[i]!.push(j); sameAddr[j]!.push(i); union(i, j); }
    }
  }
  const byNamePin = new Map<string, number[]>();
  const byName = new Map<string, number[]>();
  const byAwb = new Map<string, number[]>();
  orders.forEach((o, i) => {
    if (o.name_norm && o.pincode) { const k = `${o.name_norm}|${o.pincode}`; byNamePin.set(k, [...(byNamePin.get(k) ?? []), i]); }
    if (o.name_norm && o.name_norm.split(" ").length >= 2) byName.set(o.name_norm, [...(byName.get(o.name_norm) ?? []), i]);
    if (o.awb) byAwb.set(o.awb, [...(byAwb.get(o.awb) ?? []), i]);
  });
  for (const l of byNamePin.values()) for (let k = 1; k < l.length; k++) union(l[0]!, l[k]!);

  /**
   * The order a line belongs to.
   *
   * Meesho splits one order into sub-orders - 353785070162395269_1 through
   * _10 - and each arrives as its own line. Counted as they come, one customer
   * buying ten units of one thing looked like ten orders to the same address
   * and scored 200. The suffix is dropped so an order counts once.
   */
  const parentOf = (n: string) => n.replace(/_\d+$/, "");
  const parents = orders.map((o) => parentOf(o.order_number));

  /** How many distinct orders these lines come from, not counting this one's. */
  const otherOrders = (idxs: number[], i: number) => {
    const seen = new Set(idxs.map((j) => parents[j]!));
    seen.delete(parents[i]!);
    return seen.size;
  };

  const results: ScoreResult[] = orders.map((o, i) => {
    let s = 0;
    const r: string[] = [];
    const sa = sameAddr[i]!;
    const otherAtAddress = otherOrders(sa, i);
    if (otherAtAddress > 0) {
      const pts = rules.sameAddress + Math.max(0, otherAtAddress - 1) * rules.sameAddressExtra;
      s += pts; r.push(`${otherAtAddress + 1} orders to the same/similar address (+${pts})`);
      const sameSku = otherOrders(sa.filter((j) => o.sku && orders[j]!.sku === o.sku), i);
      if (sameSku > 0) { s += rules.sameSkuAddress; r.push(`Same product ordered ${sameSku + 1} times to this address (+${rules.sameSkuAddress})`); }

      /*
       * Collapsing sub-orders to their parent is right for counting orders —
       * ten pieces bought at once are one order, not ten. But it also hides
       * how much actually went out: a single line of one unit and a split
       * order of ten read the same.
       *
       * So the units of a split order are counted here. Only where it really
       * was split, because one line of ten is already covered by the quantity
       * rule and should not be charged twice.
       */
      const mine = sa.filter((j) => parents[j] === parents[i] && orders[j]!.sku === o.sku);
      const units = mine.reduce((n, j) => n + (Number(orders[j]!.quantity) || 1), 0);
      if (mine.length > 1 && units >= rules.splitBulkThreshold) {
        s += rules.splitBulk;
        r.push(`${units} units of one product in a single order, sent as ${mine.length} parcels (+${rules.splitBulk})`);
      }
      if (o.payment === "COD") {
        const cod = otherOrders(sa.filter((j) => orders[j]!.payment === "COD"), i);
        if (cod > 0) { s += rules.codMultiple; r.push(`${cod + 1} COD orders to this address (+${rules.codMultiple})`); }
      }
    }
    const np = o.name_norm && o.pincode ? byNamePin.get(`${o.name_norm}|${o.pincode}`) ?? [] : [];
    const npOther = otherOrders(np.filter((j) => j !== i && !sa.includes(j)), i);
    if (npOther) { s += rules.sameNamePin; r.push(`Same name at ${npOther} other address(es) in pincode ${o.pincode} (+${rules.sameNamePin})`); }
    const nm = o.name_norm ? byName.get(o.name_norm) ?? [] : [];
    const nmOther = otherOrders(nm.filter((j) => j !== i && orders[j]!.pincode !== o.pincode), i);
    if (nmOther) { s += rules.sameNameElsewhere; r.push(`Same full name in ${nmOther} order(s) at other pincodes (+${rules.sameNameElsewhere})`); }
    if (o.payment === "COD") { s += rules.codPoints; r.push(`Cash on delivery (+${rules.codPoints})`); }
    if (o.quantity >= rules.highQtyThreshold) { s += rules.highQty; r.push(`Quantity ${o.quantity} (+${rules.highQty})`); }
    /*
     * Both of the next two rules describe the same underlying fact — the order
     * number turns up more than once — so together they used to add 85 and
     * carry an order to RED on their own. They are charged only where the
     * repeat is unexplained: same item, same seller. Where the parcels hold
     * different items, the reason is still shown, with nothing added, because
     * the packer should know two parcels are going out.
     */
    const splitItems = (o.parcelVariants ?? 1) > 1;

    if (o.seen_count > 1) {
      if (splitItems) {
        r.push(`Order number appeared in ${o.seen_count} PDFs — different items, so counted once`);
      } else {
        s += rules.duplicateOrder;
        r.push(`Order number appeared in ${o.seen_count} different PDFs (+${rules.duplicateOrder})`);
      }
    }
    if (o.awb && (byAwb.get(o.awb)?.length ?? 0) > 1) { s += rules.sameAwb; r.push(`Tracking number shared with another order (+${rules.sameAwb})`); }
    // The same order number on two different tracking numbers: either the order
    // was split across parcels, or it went out twice. Only the second is worth
    // points, and the items say which it was.
    if ((o.parcels ?? 1) > 1) {
      if (splitItems) {
        r.push(`Sent as ${o.parcels} parcels — a multi-item order, not a repeat dispatch`);
      } else {
        s += rules.multipleAwb;
        r.push(`Order number sent on ${o.parcels} different tracking numbers (+${rules.multipleAwb})`);
      }
    }
    if (!o.customer_name || !o.pincode) { s += rules.incomplete; r.push(`Name or pincode missing on label (+${rules.incomplete})`); }
    const level = s >= rules.red ? "RED" : s >= rules.yellow ? "YELLOW" : "GREEN";
    return { id: o.id, order_number: o.order_number, risk_score: s, risk_level: level as ScoreResult["risk_level"], risk_reasons: r, cluster_key: null };
  });

  const groups = new Map<number, number[]>();
  for (let i = 0; i < n; i++) { const g = find(i); groups.set(g, [...(groups.get(g) ?? []), i]); }
  const clusters = new Map<string, string[]>();
  for (const idxs of groups.values()) {
    if (idxs.length < 2) continue;
    const key = idxs.map((i) => orders[i]!.order_number).sort()[0]!;
    clusters.set(key, idxs.map((i) => orders[i]!.id));
    for (const i of idxs) results[i]!.cluster_key = key;
  }
  return { results, clusters };
}
