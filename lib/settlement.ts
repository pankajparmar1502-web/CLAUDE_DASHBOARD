/**
 * Reading a marketplace settlement file.
 *
 * This replaces the import that came across from the old app, which had three
 * faults this one is written to avoid:
 *
 *  1. It summed commission, fixed fee and collection fee into one column. A
 *     flat fixed fee on a cheap, heavy product reads nothing like a commission
 *     percentage, and merging them hid that.
 *  2. On a return row it read the refund and dropped the matching sale, so an
 *     order that cost nothing looked like a loss of its whole value.
 *  3. It added the parts up to get a settlement figure instead of taking the
 *     one the file states.
 *
 * Columns are found by header name, never by position: both marketplaces move
 * their columns about between months, and Flipkart repeats headers across its
 * many sheets.
 */
import * as XLSX from "xlsx";
import { unzipSync } from "fflate";

export type SettlementKind = "order" | "ads" | "fines" | "rebate" | "services" | "recovery";

export type ParsedLine = {
  kind: SettlementKind;
  payment_date: string | null;
  ref: string | null;
  sku: string | null;
  status: string | null;
  /** Flipkart's Return Type: "Customer Return" or "Logistics Return" (an RTO). */
  return_type: string | null;
  /** Units on the line, which is what makes a large fee read as fair or not. */
  quantity: number | null;
  /** What a reverse-shipping slab is chosen by: weight, and how far it went. */
  dead_weight: number | null;
  volumetric_weight: number | null;
  shipping_zone: string | null;
  sub_category: string | null;
  /** The marketplace's order id, as its support form expects it. */
  order_id: string | null;
  sale: number;
  sale_return: number;
  commission: number;
  fixed_fee: number;
  collection_fee: number;
  shipping: number;
  return_charges: number;
  ads: number;
  tax: number;
  recovery: number;
  compensation: number;
  other: number;
  /** Worked out from the parts, so the row always reconciles with itself. */
  settlement: number;
  /** What the file said, when it says one. Any gap between the two is worth knowing. */
  reported_settlement: number | null;
};

const EMPTY: Omit<ParsedLine, "kind"> = {
  payment_date: null, ref: null, sku: null, status: null,
  sale: 0, sale_return: 0, commission: 0, fixed_fee: 0, collection_fee: 0,
  shipping: 0, return_charges: 0, ads: 0, tax: 0, recovery: 0, compensation: 0, other: 0,
  return_type: null,
  quantity: null,
  dead_weight: null, volumetric_weight: null, shipping_zone: null, sub_category: null, order_id: null,
  settlement: 0, reported_settlement: null,
};

/** Headers carry units, footnotes and stray spacing; none of it is meaningful. */
const norm = (s: unknown): string =>
  String(s ?? "").toLowerCase().replace(/\(.*?\)/g, " ").replace(/\[.*?\]/g, " ")
    .replace(/[^a-z0-9%]+/g, " ").trim();

function money(v: unknown): number {
  if (v === null || v === undefined) return 0;
  if (typeof v === "number") return Number.isFinite(v) ? v : 0;
  const s = String(v).trim();
  if (!s || /^(na|n\/a|not available|-)$/i.test(s)) return 0;
  const n = Number(s.replace(/[₹,\s]/g, ""));
  return Number.isFinite(n) ? n : 0;
}

function text(v: unknown): string | null {
  if (v === null || v === undefined) return null;
  const s = String(v).trim();
  if (!s || /^(na|n\/a|not available)$/i.test(s)) return null;
  return s;
}

/** A date in whatever shape the sheet wrote it, as YYYY-MM-DD. */
function day(v: unknown): string | null {
  if (v === null || v === undefined || v === "") return null;
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  const s = String(v).trim();
  if (!s || /^(na|n\/a)$/i.test(s)) return null;
  let m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = /^(\d{2})[-/](\d{2})[-/](\d{4})/.exec(s);
  if (m) return `${m[3]}-${m[2]}-${m[1]}`;
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? null : d.toISOString().slice(0, 10);
}

type Grid = unknown[][];

const sheetGrid = (wb: XLSX.WorkBook, name: string): Grid =>
  XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[name], { header: 1, raw: true, defval: null });

/**
 * A reader over one header row.
 *
 * Flipkart repeats a header such as "Sale Amount" in more than one column
 * group, so `at` takes the first match and `nth` reaches a later one. A header
 * that is not there reads as zero rather than throwing: the files gain and lose
 * columns between months, and a missing charge is a charge of nothing.
 */
function columns(header: unknown[]) {
  const names = header.map(norm);
  /**
   * Exact first, then a prefix.
   *
   * Flipkart writes its own formula into some headers - "Bank Settlement Value
   * (Rs.) = SUM(I:Q)" - so those only ever match on a prefix. Exact has to win
   * where both are possible, or "Commission" would land on "Commission Rate".
   */
  const indexes = (want: string) => {
    const w = norm(want);
    const exact = names.flatMap((n, i) => (n === w ? [i] : []));
    if (exact.length) return exact;
    return names.flatMap((n, i) => (n.startsWith(w) ? [i] : []));
  };
  const at = (want: string) => indexes(want)[0] ?? -1;

  return {
    at,
    nth: (want: string, n: number) => indexes(want)[n] ?? -1,
    has: (want: string) => indexes(want).length > 0,
    money: (row: unknown[], want: string) => { const i = at(want); return i < 0 ? 0 : money(row[i]); },
    moneyAt: (row: unknown[], i: number) => (i < 0 ? 0 : money(row[i])),
    text: (row: unknown[], want: string) => { const i = at(want); return i < 0 ? null : text(row[i]); },
    /** A whole count, where a missing or unreadable cell means "not stated". */
    int: (row: unknown[], want: string) => {
      const i = at(want);
      if (i < 0) return null;
      const n = Math.round(money(row[i]));
      return Number.isFinite(n) && n !== 0 ? n : null;
    },
    day: (row: unknown[], want: string) => { const i = at(want); return i < 0 ? null : day(row[i]); },
  };
}

/** The first row that carries a header we recognise, searched from the top. */
function findHeader(grid: Grid, must: string[], limit = 25): number {
  for (let r = 0; r < Math.min(grid.length, limit); r++) {
    const names = (grid[r] ?? []).map(norm);
    if (must.every((m) => names.includes(norm(m)))) return r;
  }
  return -1;
}

const total = (l: Omit<ParsedLine, "kind" | "settlement">) =>
  l.sale + l.sale_return + l.commission + l.fixed_fee + l.collection_fee + l.shipping
  + l.return_charges + l.ads + l.tax + l.recovery + l.compensation + l.other;

const finish = (kind: SettlementKind, l: Omit<ParsedLine, "kind" | "settlement">): ParsedLine =>
  ({ kind, ...l, settlement: Number(total(l).toFixed(2)) });

// ---------------------------------------------------------------- Flipkart

/**
 * Flipkart ships one workbook with a sheet per kind of transaction. "Orders"
 * carries the sales; the rest are fines, ads, rebates and bought services.
 *
 * Marketplace Fee is the sum of the fourteen charge columns beside it, so the
 * charges are read one by one and the total is never read: taking both would
 * count every fee twice.
 */
function parseFlipkart(wb: XLSX.WorkBook): ParsedLine[] {
  const out: ParsedLine[] = [];

  const orders = wb.SheetNames.find((n) => /^orders$/i.test(n.trim()));
  if (orders) {
    const grid = sheetGrid(wb, orders);
    const h = findHeader(grid, ["Order item ID", "Payment Date"]);
    if (h >= 0) {
      const c = columns(grid[h]);
      // "Sale Amount" appears again under Buyer Sale Details; the first is the
      // settled figure and the one that belongs here.
      const saleCol = c.nth("Sale Amount", 0);
      for (const row of grid.slice(h + 1)) {
        if (!row || !text(row[c.at("Order item ID")])) continue;
        const l = {
          ...EMPTY,
          payment_date: c.day(row, "Payment Date"),
          ref: c.text(row, "Order item ID"),
          sku: c.text(row, "Seller SKU"),
          quantity: c.int(row, "Quantity"),
          status: c.text(row, "Item Return Status") ?? c.text(row, "Additional Information"),
          // Whose return this is, which the status alone never says: a
          // Logistics Return is an RTO, a Customer Return is the buyer
          // sending it back after delivery.
          return_type: c.text(row, "Return Type"),
          // The three facts a reverse-shipping slab is picked by.
          dead_weight: c.money(row, "Dead Weight") || null,
          volumetric_weight: c.money(row, "Volumetric Weight") || null,
          shipping_zone: c.text(row, "Shipping Zone"),
          // Flipkart's own name for the shelf this item sits on. The fee
          // tables are published per sub-category, so this is what a charge
          // must be checked against.
          sub_category: c.text(row, "Product Sub Category"),
          // The OD-prefixed number, which is the one Flipkart's own ticket
          // form takes. The item id it bills against will not be accepted.
          order_id: c.text(row, "Order ID"),
          sale: c.moneyAt(row, saleCol),
          sale_return: c.money(row, "Refund"),
          commission: c.money(row, "Commission"),
          fixed_fee: c.money(row, "Fixed Fee"),
          collection_fee: c.money(row, "Collection Fee"),
          shipping: c.money(row, "Shipping Fee") + c.money(row, "Pick And Pack Fee"),
          return_charges: c.money(row, "Reverse Shipping Fee"),
          tax: c.money(row, "Taxes"),
          compensation: c.money(row, "Protection Fund"),
          // Every remaining charge inside Marketplace Fee, plus the offer side,
          // so the parts still add up to what the file settled.
          // Bank Settlement Value = SUM(I:Q), which is sale, the two offer
          // columns, customer add-ons, the marketplace fee, taxes, offer
          // adjustments, protection fund and refund. The fee is read charge by
          // charge above, so everything else in that span belongs here - and
          // "My share", the seller-funded part of a discount, is easy to miss.
          other: c.money(row, "Total Offer Amount") + c.money(row, "My share")
            + c.money(row, "Customer Add-ons Amount") + c.money(row, "Offer Adjustments")
            + c.money(row, "No Cost Emi Fee Reimbursement") + c.money(row, "Installation Fee")
            + c.money(row, "Tech Visit Fee") + c.money(row, "Uninstallation & Packaging Fee")
            + c.money(row, "Customer Add-ons Amount Recovery") + c.money(row, "Franchise Fee")
            + c.money(row, "Shopsy Marketing Fee") + c.money(row, "Product Cancellation Fee"),
          reported_settlement: c.has("Bank Settlement Value") ? c.money(row, "Bank Settlement Value") : null,
        };
        out.push(finish("order", l));
      }
    }
  }

  /** Fines, ads and the bought services all share one small shape. */
  const simple = (
    re: RegExp, kind: SettlementKind, must: string[],
    put: (amount: number) => Partial<Omit<ParsedLine, "kind" | "settlement">>,
    amountOf: (c: ReturnType<typeof columns>, row: unknown[]) => number,
    refOf: (c: ReturnType<typeof columns>, row: unknown[]) => string | null,
  ) => {
    const name = wb.SheetNames.find((n) => re.test(n.trim()));
    if (!name) return;
    const grid = sheetGrid(wb, name);
    const h = findHeader(grid, must);
    if (h < 0) return;
    const c = columns(grid[h]);
    for (const row of grid.slice(h + 1)) {
      if (!row) continue;
      const ref = refOf(c, row);
      const amount = amountOf(c, row);
      if (!ref && !amount) continue;
      const l = {
        ...EMPTY,
        payment_date: c.day(row, "Payment Date") ?? c.day(row, "Transaction Date") ?? c.day(row, "Purchase Date"),
        ref, ...put(amount),
      };
      out.push(finish(kind, l));
    }
  };

  simple(/^fines$/i, "fines", ["Transaction ID"],
    (amount) => ({ recovery: amount }),
    (c, row) => c.money(row, "Settlement Value") || c.money(row, "Total Amount"),
    (c, row) => c.text(row, "Transaction ID") ?? c.text(row, "NEFT ID"));

  simple(/^ads$/i, "ads", ["Campaign / Transaction ID"],
    (amount) => ({ ads: amount }),
    (c, row) => c.money(row, "Settlement Value"),
    (c, row) => c.text(row, "Campaign / Transaction ID") ?? c.text(row, "NEFT ID"));

  simple(/^mp.?fee.?rebate$/i, "rebate", ["Order item ID"],
    (amount) => ({ other: amount }),
    (c, row) => c.money(row, "Settlement Value"),
    (c, row) => c.text(row, "Order item ID"));

  for (const re of [/value added services/i, /support services/i, /google ads services/i,
                    /review accelerator/i, /insight subscription/i]) {
    simple(re, "services", ["Service Order ID"],
      (amount) => ({ other: amount }),
      (c, row) => c.money(row, "Settlement Value"),
      (c, row) => c.text(row, "Service Order ID"));
  }

  simple(/tcs.?recovery/i, "recovery", ["Service Order ID"],
    (amount) => ({ tax: amount }),
    (c, row) => c.money(row, "Settlement Value"),
    (c, row) => c.text(row, "Service Order ID"));

  return out;
}

// ------------------------------------------------------------------ Meesho

/**
 * Meesho ships a zip of one workbook. "Order Payments" has two header rows -
 * a group band above, the real names below - and a third row of formula
 * letters before the data starts.
 *
 * "Fixed Fee (Incl. GST)" appears twice. Only the first is part of the
 * settlement formula the sheet prints, so only the first is read.
 */
function parseMeesho(wb: XLSX.WorkBook): ParsedLine[] {
  const out: ParsedLine[] = [];

  const orders = wb.SheetNames.find((n) => /order payments/i.test(n.trim()));
  if (orders) {
    const grid = sheetGrid(wb, orders);
    const h = findHeader(grid, ["Sub Order No", "Final Settlement Amount"]);
    if (h >= 0) {
      const c = columns(grid[h]);
      const fixedCol = c.nth("Fixed Fee", 0);
      for (const row of grid.slice(h + 1)) {
        if (!row) continue;
        const ref = c.text(row, "Sub Order No");
        if (!ref) continue;
        const l = {
          ...EMPTY,
          payment_date: c.day(row, "Payment Date"),
          ref,
          sku: c.text(row, "Supplier SKU"),
          quantity: c.int(row, "Quantity"),
          status: c.text(row, "Live Order Status"),
          sale: c.money(row, "Total Sale Amount"),
          sale_return: c.money(row, "Total Sale Return Amount"),
          commission: c.money(row, "Meesho Commission"),
          fixed_fee: c.moneyAt(row, fixedCol),
          shipping: c.money(row, "Shipping Charge"),
          return_charges: c.money(row, "Return Shipping Charge"),
          tax: c.money(row, "TCS") + c.money(row, "TDS"),
          recovery: c.money(row, "Recovery"),
          compensation: c.money(row, "Compensation") + c.money(row, "Claims"),
          other: c.money(row, "Warehousing fee") + c.money(row, "Return premium")
            + c.money(row, "Return premium of Return")
            + c.money(row, "Meesho gold platform fee") + c.money(row, "Meesho mall platform fee")
            // The settlement formula Meesho prints in the sheet lists the net
            // support charge but not the GST on it, so the GST stays out.
            + c.money(row, "GST Compensation") + c.money(row, "Net Other Support Service Charges"),
          reported_settlement: c.has("Final Settlement Amount") ? c.money(row, "Final Settlement Amount") : null,
        };
        out.push(finish("order", l));
      }
    }
  }

  const ads = wb.SheetNames.find((n) => /ads cost/i.test(n.trim()));
  if (ads) {
    const grid = sheetGrid(wb, ads);
    const h = findHeader(grid, ["Campaign ID", "Total Ads Cost"]);
    if (h >= 0) {
      const c = columns(grid[h]);
      for (const row of grid.slice(h + 1)) {
        if (!row) continue;
        const ref = c.text(row, "Campaign ID");
        const amount = c.money(row, "Total Ads Cost");
        if (!ref || !amount) continue;
        // Meesho prints the ad spend positive; it is money taken off the payout.
        out.push(finish("ads", {
          ...EMPTY, payment_date: c.day(row, "Deduction Date"), ref, ads: -Math.abs(amount),
        }));
      }
    }
  }

  const comp = wb.SheetNames.find((n) => /compensation and recovery/i.test(n.trim()));
  if (comp) {
    const grid = sheetGrid(wb, comp);
    const h = findHeader(grid, ["Program Name", "Reason"]);
    if (h >= 0) {
      const c = columns(grid[h]);
      for (const row of grid.slice(h + 1)) {
        if (!row) continue;
        const name = c.text(row, "Program Name");
        const amount = c.money(row, "Amount");
        if (!name || !amount) continue;
        out.push(finish("recovery", {
          ...EMPTY, payment_date: c.day(row, "Date"), ref: name,
          status: c.text(row, "Reason"),
          ...(amount < 0 ? { recovery: amount } : { compensation: amount }),
        }));
      }
    }
  }

  return out;
}

// ------------------------------------------------------------------- entry

const workbook = (buf: ArrayBuffer): XLSX.WorkBook =>
  XLSX.read(new Uint8Array(buf), { type: "array", cellDates: true });

/** The one workbook inside a Meesho zip; the largest, if it ever ships more. */
function workbookFromZip(buf: ArrayBuffer): XLSX.WorkBook {
  const files = unzipSync(new Uint8Array(buf));
  const sheets = Object.entries(files)
    .filter(([name]) => /\.xlsx?$/i.test(name) && !name.startsWith("__MACOSX"))
    .sort((a, b) => b[1].length - a[1].length);
  if (!sheets.length) throw new Error("The zip holds no spreadsheet.");
  return XLSX.read(sheets[0][1], { type: "array", cellDates: true });
}

export function parseSettlementFile(
  fileName: string, platform: string, buf: ArrayBuffer,
): ParsedLine[] {
  const wb = /\.zip$/i.test(fileName.trim()) ? workbookFromZip(buf) : workbook(buf);
  const meesho = /meesho/i.test(platform)
    || wb.SheetNames.some((n) => /order payments/i.test(n));
  return meesho ? parseMeesho(wb) : parseFlipkart(wb);
}

/** The parser that wrote a row, so a re-read replaces only its own earlier work. */
export const PARSER_VERSION = 7;
