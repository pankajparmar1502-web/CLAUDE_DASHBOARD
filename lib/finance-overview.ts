/**
 * The Finance overview's figures.
 *
 * Every number here comes out of one database function, so the cards, the
 * charts and the tables are reading the same arithmetic. Deductions arrive
 * positive: they are costs, and a cost that is drawn as a negative bar is
 * read wrong by everyone except the person who built the chart.
 */

export type Totals = {
  gross: number | null; returns_value: number | null; commission: number | null;
  shipping_fees: number | null; return_shipping: number | null; tax: number | null;
  other_adj: number | null; ads: number | null; fines: number | null;
  recovery: number | null; compensation: number | null;
  settlement: number | null; reported: number | null;
  orders: number | null; units: number | null;
};

export type DailyRow = {
  day: string; gross: number; settlement: number; commission: number;
  return_shipping: number; ads: number; deductions: number; orders: number;
};

export type SliceRow = {
  platform?: string; firm?: string;
  gross: number; settlement: number; commission: number; shipping_fees: number;
  return_shipping: number; ads: number; fines: number; compensation: number;
  recovery?: number; orders: number;
};

export type Overview = {
  from: string; to: string; days: number;
  totals: Totals; previous: Partial<Totals>;
  daily: DailyRow[]; platforms: SliceRow[]; firms: SliceRow[];
};

export const n = (v: number | null | undefined) => Number(v ?? 0);

/** Everything the marketplace kept, whatever it called it. */
export const deductionsOf = (t: Partial<Totals>) =>
  n(t.commission) + n(t.shipping_fees) + n(t.return_shipping)
  + n(t.tax) + n(t.ads) + n(t.fines) + n(t.recovery) + n(t.other_adj);

/** Change against the same length of time just before, as a percentage. */
export function movement(now: number, before: number): number | null {
  if (!before) return null;
  return Math.round(((now - before) / Math.abs(before)) * 1000) / 10;
}

export type Insight = { text: string; tone: "good" | "bad" | "plain" };

/**
 * What the figures say, in sentences.
 *
 * Only differences worth acting on are mentioned: a line for every metric is
 * a wall, and a wall gets skipped. Nothing is written unless the arithmetic
 * behind it is in the data above.
 */
export function insightsFrom(o: Overview): Insight[] {
  const out: Insight[] = [];
  const t = o.totals, p = o.previous;
  const say = (v: number | null) => `${Math.abs(v ?? 0)}%`;

  const rs = movement(n(t.return_shipping), n(p.return_shipping));
  if (rs !== null && Math.abs(rs) >= 5) {
    out.push({
      text: `Return shipping ${rs > 0 ? "rose" : "fell"} ${say(rs)} against the previous ${o.days} days.`,
      tone: rs > 0 ? "bad" : "good",
    });
  }

  const st = movement(n(t.settlement), n(p.settlement));
  if (st !== null && Math.abs(st) >= 3) {
    out.push({
      text: `Net settlement ${st > 0 ? "rose" : "fell"} ${say(st)} against the previous ${o.days} days.`,
      tone: st > 0 ? "good" : "bad",
    });
  }

  const ad = movement(n(t.ads), n(p.ads));
  if (ad !== null && Math.abs(ad) >= 10) {
    out.push({
      text: `Advertising ${ad > 0 ? "rose" : "fell"} ${say(ad)} against the previous ${o.days} days.`,
      tone: ad > 0 ? "bad" : "good",
    });
  }

  const settled = o.platforms.reduce((a, r) => a + r.settlement, 0);
  const lead = [...o.platforms].sort((a, b) => b.settlement - a.settlement)[0];
  if (lead && settled > 0) {
    out.push({
      text: `${lead.platform} brought ${Math.round((lead.settlement / settled) * 100)}% of the settlement.`,
      tone: "plain",
    });
  }

  const topFirm = [...o.firms].sort((a, b) => b.settlement - a.settlement)[0];
  if (topFirm) out.push({ text: `${topFirm.firm} settled the most this period.`, tone: "plain" });

  // A firm keeping a much smaller share of its own sales than the rest is
  // where money is going missing, and it is invisible in the totals.
  const rate = (r: SliceRow) => (r.gross > 0 ? r.settlement / r.gross : null);
  const rates = o.firms.map(rate).filter((v): v is number => v !== null);
  if (rates.length > 2) {
    const mean = rates.reduce((a, b) => a + b, 0) / rates.length;
    const worst = [...o.firms].filter((f) => rate(f) !== null)
      .sort((a, b) => (rate(a) as number) - (rate(b) as number))[0];
    const r = rate(worst) as number;
    if (mean - r > 0.08) {
      out.push({
        text: `${worst.firm} keeps ${Math.round(r * 100)}% of its sales against ${Math.round(mean * 100)}% across the firms.`,
        tone: "bad",
      });
    }
  }

  const byDeduction = [...o.daily].sort((a, b) => b.deductions - a.deductions)[0];
  const avg = o.daily.length
    ? o.daily.reduce((a, d) => a + d.deductions, 0) / o.daily.length : 0;
  if (byDeduction && avg > 0 && byDeduction.deductions > avg * 2) {
    out.push({ text: `Deductions on ${byDeduction.day} were more than double the daily average.`, tone: "bad" });
  }

  return out;
}

/** Days folded into weeks or months, for the longer views of the same chart. */
export function fold(rows: DailyRow[], by: "day" | "week" | "month"): DailyRow[] {
  if (by === "day") return rows;
  const key = (d: string) => {
    if (by === "month") return d.slice(0, 7);
    // Weeks run Monday to Sunday, which is how the shop's own week runs.
    const date = new Date(`${d}T00:00:00Z`);
    const back = (date.getUTCDay() + 6) % 7;
    date.setUTCDate(date.getUTCDate() - back);
    return date.toISOString().slice(0, 10);
  };
  const out = new Map<string, DailyRow>();
  for (const r of rows) {
    const k = key(r.day);
    const at = out.get(k) ?? { ...r, day: k, gross: 0, settlement: 0, commission: 0, return_shipping: 0, ads: 0, deductions: 0, orders: 0 };
    at.gross += r.gross; at.settlement += r.settlement; at.commission += r.commission;
    at.return_shipping += r.return_shipping; at.ads += r.ads;
    at.deductions += r.deductions; at.orders += r.orders;
    out.set(k, at);
  }
  return [...out.values()].sort((a, b) => a.day.localeCompare(b.day));
}
