// Pure label / invoice text parsing. Works only with what is printed on the
// page: a value that is not there comes back null rather than guessed, and the
// confidence score decides whether the reading goes to Extraction Review.
export { firmOf, firmForGstin } from "./firms";

export type ParsedOrder = {
  order_number: string;
  marketplace: string;
  invoice_number: string | null;
  order_date: string | null;
  invoice_date: string | null;
  awb: string | null;
  courier: string | null;
  route_code: string | null;
  payment: "PREPAID" | "COD" | "UNKNOWN";
  customer_name: string | null;
  address_raw: string | null;
  city: string | null;
  state: string | null;
  pincode: string | null;
  sku: string | null;
  product: string | null;
  quantity: number;
  amount: number | null;
  purchase_order_number: string | null;
  size: string | null;
  color: string | null;
  hsn: string | null;
  gross_amount: number | null;
  discount: number | null;
  taxable_value: number | null;
  tax_amount: number | null;
  pickup_info: string | null;
  shipping_codes: string | null;
  raw_pdf_text: string;
  page_number: number;
  extraction_method: "TEXT" | "OCR";
  extraction_confidence: number;
  extraction_status: "OK" | "EXTRACTION_REVIEW_REQUIRED";
  missing_fields: string[];
};

export type PageIssue = { page_number: number; reason: string; raw_pdf_text: string };

// How much each field matters to the confidence score.
const WEIGHTS: [keyof ParsedOrder, number][] = [
  ["customer_name", 2], ["address_raw", 2], ["pincode", 2], ["city", 1], ["state", 1],
  ["awb", 1.5], ["sku", 1], ["product", 1], ["courier", 0.5], ["payment", 1],
];
export const REVIEW_THRESHOLD = 0.75;

export function scoreExtraction(o: ParsedOrder): ParsedOrder {
  let have = 0, total = 0;
  const missing: string[] = [];
  for (const [k, w] of WEIGHTS) {
    total += w;
    const v = o[k];
    const ok = v !== null && v !== undefined && v !== "" && v !== "UNKNOWN";
    if (ok) have += w; else missing.push(k);
  }
  let conf = have / total;
  if (o.extraction_method === "OCR") conf = Math.min(conf, 0.85);
  conf = Math.round(conf * 100) / 100;
  return {
    ...o, missing_fields: missing, extraction_confidence: conf,
    extraction_status: conf < REVIEW_THRESHOLD ? "EXTRACTION_REVIEW_REQUIRED" : "OK",
  };
}

const num = (s: string | undefined | null) => {
  if (s == null) return null;
  const n = parseFloat(s.replace(/,/g, ""));
  return Number.isFinite(n) ? n : null;
};

function parseIndianDate(s: string | undefined): string | null {
  if (!s) return null;
  const m = s.match(/(\d{2})-(\d{2})-(\d{4}),?\s*(\d{1,2}):(\d{2})\s*(AM|PM)?/i);
  if (!m) return null;
  let h = parseInt(m[4]!, 10);
  const ap = m[6]?.toUpperCase();
  if (ap === "PM" && h < 12) h += 12;
  if (ap === "AM" && h === 12) h = 0;
  const d = new Date(`${m[3]!}-${m[2]!}-${m[1]!}T${String(h).padStart(2, "0")}:${m[5]!}:00+05:30`);
  return isNaN(d.getTime()) ? null : d.toISOString();
}

const STATE_CODES: Record<string, string> = {
  AP: "Andhra Pradesh", AR: "Arunachal Pradesh", AS: "Assam", BR: "Bihar", CT: "Chhattisgarh", CG: "Chhattisgarh",
  GA: "Goa", GJ: "Gujarat", HR: "Haryana", HP: "Himachal Pradesh", JH: "Jharkhand", KA: "Karnataka", KL: "Kerala",
  MP: "Madhya Pradesh", MH: "Maharashtra", MN: "Manipur", ML: "Meghalaya", MZ: "Mizoram", NL: "Nagaland",
  OR: "Odisha", OD: "Odisha", PB: "Punjab", RJ: "Rajasthan", SK: "Sikkim", TN: "Tamil Nadu", TS: "Telangana",
  TG: "Telangana", TR: "Tripura", UP: "Uttar Pradesh", UK: "Uttarakhand", UT: "Uttarakhand", WB: "West Bengal",
  DL: "Delhi", JK: "Jammu and Kashmir", LA: "Ladakh", CH: "Chandigarh", PY: "Puducherry",
  AN: "Andaman and Nicobar", DN: "Dadra and Nagar Haveli", DD: "Daman and Diu", LD: "Lakshadweep",
};

export const expandState = (code: string) => STATE_CODES[code.toUpperCase()] ?? code.toUpperCase();

const STATE_NAMES = [...new Set(Object.values(STATE_CODES))].sort((a, b) => b.length - a.length);

/**
 * The state and PIN read back out of the address line.
 *
 * Label layouts vary: some print "City, State - PIN" on its own line, which
 * the parsers below pick up, and some bury the state in the address text or
 * print only the courier's ISO code (IN-WB). Those labels were landing with
 * no state at all, and the Top state chart counted them as "Not on label".
 * Nothing is inferred from the PIN - a guessed state is worse than a blank.
 */
export function completeAddress<T extends {
  address_raw: string | null; state: string | null; pincode: string | null;
}>(row: T): T {
  const addr = row.address_raw;
  if (!addr) return row;

  if (!row.state?.trim()) {
    const iso = addr.match(/\bIN-([A-Za-z]{2})\b/);
    const byIso = iso ? STATE_CODES[iso[1]!.toUpperCase()] : undefined;
    const byName = STATE_NAMES.find((n) => addr.toLowerCase().includes(n.toLowerCase()));
    const found = byIso ?? byName;
    if (found) row = { ...row, state: found };
  }

  if (!row.pincode?.trim()) {
    const pin = addr.match(/(?:^|[^0-9])([1-8][0-9]{5})(?:[^0-9]|$)/);
    if (pin) row = { ...row, pincode: pin[1]! };
  }

  return row;
}

export function sellerGstin(text: string): string | null {
  return text.match(/GSTIN\s*[-:]?\s*([0-9]{2}[A-Z0-9]{13})/i)?.[1] ?? null;
}

/* ------------------------------------------------------------------ Flipkart */

export function parseFlipkartSection(text: string, pageNumber: number): ParsedOrder | null {
  const orderM = text.match(/\b(OD\d{15,22})\b\s*(PREPAID|COD)?/i);
  if (!orderM) return null;
  const lines = text.split("\n").map((l) => l.trim());

  // Address block: after "Shipping/Customer address:" until the invoice starts.
  const start = lines.findIndex((l) => /^Shipping\/Customer address:/i.test(l));
  let name: string | null = null;
  const addrLines: string[] = [];
  let city: string | null = null, pincode: string | null = null, state: string | null = null;
  if (start >= 0) {
    for (let i = start + 1; i < lines.length; i++) {
      const l = lines[i]!;
      if (!l) continue;
      if (/^(Not for resale|Sold By|Tax Invoice|Printed at)/i.test(l)) break;
      const nm = l.match(/^Name:\s*(.+)$/i);
      if (nm) { name = nm[1]!.replace(/[,\s]+$/, "").trim(); continue; }
      const pin = l.match(/^(.*?)\s*-\s*(\d{6}),?\s*IN-([A-Z]{2})/i);
      if (pin) {
        city = pin[1]!.replace(/,$/, "").trim() || null;
        pincode = pin[2]!;
        state = expandState(pin[3]!);
        break;
      }
      addrLines.push(l);
    }
  }

  const skuM = text.match(/SKU ID \| Description\s*QTY\s*\n\s*\d+\s+([^\n|]+?)\s*\|\s*([\s\S]+?)\s+(\d+)[ \t]*(?:\n|$)/i);
  const awbM = text.match(/AWB No\.\s*([A-Z0-9]+)/i);
  const courierM = text.match(/^([A-Za-z][A-Za-z .&-]*(?:Logistics|Express|Courier|Delhivery|Shadowfax|Xpressbees|Ecom)[A-Za-z .]*)$/im);
  const routeM = text.match(/^\(([A-Z])\)\s*([A-Z]{2,4}\/[A-Z]{2,4})/m);
  const invM = text.match(/Invoice No:\s*\n?\s*([A-Z0-9]+)/i);
  const odM = text.match(/Order Date:\s*([0-9-]+,\s*[0-9:]+\s*(?:AM|PM)?)/i);
  const idM = text.match(/Invoice Date:\s*([0-9-]+,\s*[0-9:]+)\s*\n?\s*(AM|PM)?/i);
  const totalM = text.match(/TOTAL PRICE:\s*([0-9.,]+)/i);
  const qtyTotal = text.match(/TOTAL QTY:\s*(\d+)/i);

  const rawSku = skuM?.[1]?.trim() ?? null;
  const skuQuantity = rawSku?.match(/^(\d+)\s*QTY\s*-\s*/i)?.[1];
  const sku = rawSku?.replace(/^\d+\s*QTY\s*-\s*/i, "").trim() || null;
  const totalQuantity = parseInt(qtyTotal?.[1] ?? "", 10);
  const columnQuantity = parseInt(skuM?.[3] ?? "", 10);
  const prefixQuantity = skuQuantity ? parseInt(skuQuantity, 10) : null;
  const quantity = Number.isFinite(totalQuantity) && totalQuantity > 0
    ? totalQuantity
    : Number.isFinite(columnQuantity) && columnQuantity > 1
      ? columnQuantity
      : prefixQuantity && prefixQuantity > 0
        ? prefixQuantity
        : Number.isFinite(columnQuantity) && columnQuantity > 0 ? columnQuantity : 1;

  // The invoice carries the full product name; the label column is truncated.
  let product = skuM?.[2]?.trim() ?? null;
  const invProd = text.match(/Value IGST CESS Total\s*\n([\s\S]+?)\n\s*(?:HSN:|\|)/i);
  if (invProd) {
    const p = invProd[1]!.split("\n").join(" ").split("|")[0]!.trim();
    if (p.length > (product?.length ?? 0)) product = p;
  }

  const lineM = text.match(/(?:^|\s)(\d+)\s+(-?[\d.]+)\s+(-?[\d.]+)\s+(-?[\d.]+)\s+(-?[\d.]+)\s+(-?[\d.]+)\s+(-?[\d.]+)\s*$/m);
  const hsnM = text.match(/HSN(?:\/SAC)?:\s*(\d{4,8})/i);
  const poM = text.match(/\b(?:PO|Purchase Order)\s*(?:No\.?|Number|#)?\s*[:.]?\s*([A-Z0-9-]{5,})/i);
  const sizeM = text.match(/\bSize\s*[:\-]\s*([A-Za-z0-9./ ]{1,12}?)(?:\s{2,}|\||\n|,|$)/i);
  const colorM = text.match(/\bColou?r\s*[:\-]\s*([A-Za-z ]{2,20}?)(?:\s{2,}|\||\n|,|$)/i);
  const hbd = text.match(/HBD:\s*([0-9 -]+)/i)?.[1]?.trim();
  const cpd = text.match(/CPD:\s*([0-9 -]+)/i)?.[1]?.trim();
  const svc = text.match(/^(STD|EXP|EXPRESS|ECONOMY)\s+([A-Z])\s*$/m);
  const sortCode = text.match(/^(B\d+)\s*$/m)?.[1];
  const pickup = [hbd && `Handover by ${hbd}`, cpd && `Customer promise ${cpd}`].filter(Boolean).join(" · ") || null;
  const codes = [svc && `${svc[1]} ${svc[2]}`, sortCode && `Sort ${sortCode}`].filter(Boolean).join(" · ") || null;

  return completeAddress<ParsedOrder>({
    order_number: orderM[1]!.toUpperCase(),
    marketplace: "Flipkart",
    invoice_number: invM?.[1] ?? null,
    order_date: parseIndianDate(odM?.[1]),
    invoice_date: parseIndianDate(idM ? `${idM[1]!} ${idM[2] ?? ""}` : undefined),
    awb: awbM?.[1] ?? null,
    courier: courierM?.[1]?.trim() ?? null,
    route_code: routeM ? `(${routeM[1]!}) ${routeM[2]!}` : null,
    payment: (orderM[2]?.toUpperCase() as "PREPAID" | "COD") ?? "UNKNOWN",
    customer_name: name,
    address_raw: addrLines.join(" ").replace(/\s+/g, " ").replace(/,{2,}/g, ",").trim() || null,
    city, state, pincode,
    sku, product, quantity,
    amount: totalM ? parseFloat(totalM[1]!.replace(/,/g, "")) : null,
    purchase_order_number: poM?.[1] ?? null,
    size: sizeM?.[1]?.trim() || null,
    color: colorM?.[1]?.trim() || null,
    hsn: hsnM?.[1] ?? null,
    gross_amount: num(lineM?.[2]),
    discount: lineM ? Math.abs(num(lineM[3]) ?? 0) : null,
    taxable_value: num(lineM?.[4]),
    tax_amount: lineM ? (num(lineM[5]) ?? 0) + (num(lineM[6]) ?? 0) : null,
    pickup_info: pickup,
    shipping_codes: codes,
    raw_pdf_text: text, page_number: pageNumber,
    extraction_method: "TEXT", extraction_confidence: 1, extraction_status: "OK", missing_fields: [],
  });
}

/** One section per distinct Flipkart label header on a page. */
export function splitSections(page: string): string[] {
  const re = /\bOD\d{15,22}\b\s*(?:PREPAID|COD)\b/gi;
  const idx: number[] = [];
  const seen = new Set<string>();
  for (const m of page.matchAll(re)) {
    const space = m[0].search(/\s/);
    const id = m[0].slice(0, space > 0 ? space : undefined);
    if (seen.has(id)) continue;
    seen.add(id);
    idx.push(m.index ?? 0);
  }
  if (idx.length <= 1) return [page];
  const starts = idx.map((i, k) => (k === 0 ? 0 : page.lastIndexOf("\n", i) + 1));
  return starts.map((st, k) => page.slice(st, starts[k + 1] ?? page.length));
}

/* -------------------------------------------------------------------- Meesho */

const rs = (s: string | undefined) => (s == null ? null : num(s.replace(/^Rs\.?/i, "")));

function dotDate(s: string | undefined): string | null {
  const m = s?.match(/(\d{2})\.(\d{2})\.(\d{4})/);
  if (!m) return null;
  const d = new Date(`${m[3]}-${m[2]}-${m[1]}T00:00:00+05:30`);
  return isNaN(d.getTime()) ? null : d.toISOString();
}

export function parseMeeshoPage(text: string, pageNumber: number): ParsedOrder | null {
  const lines = text.split("\n").map((l) => l.trim());
  const hdr = lines.findIndex((l) => /^SKU\s+Size\s+Qty\s+Color\s+Order No\.?/i.test(l));
  if (hdr < 0) return null;
  const row = lines[hdr + 1] ?? "";
  const rm = row.match(/^(.+?)\s+(Free Size|[A-Z0-9]{1,5}|\S+)\s+(\d+)\s+(\S+)\s+(\d{10,}_\d+)$/);
  if (!rm) return null;

  const ca = lines.findIndex((l) => /^Customer Address$/i.test(l));
  const ret = lines.findIndex((l) => /^If undelivered/i.test(l));
  let name: string | null = null, city: string | null = null, state: string | null = null, pincode: string | null = null;
  let addr: string[] = [];
  if (ca >= 0 && ret > ca) {
    const blk = lines.slice(ca + 1, ret).filter(Boolean);
    name = blk[0] ?? null;
    const last = blk[blk.length - 1] ?? "";
    const pm = last.match(/^(.*?),\s*([A-Za-z &]+),\s*(\d{6})$/);
    if (pm) { city = pm[1]!.trim(); state = pm[2]!.trim(); pincode = pm[3]!; }
    addr = blk.slice(1);
  }

  const after = (label: RegExp) => { const i = lines.findIndex((l) => label.test(l)); return i >= 0 ? lines[i + 1] : undefined; };
  const payLine = lines.find((l) => /^(COD|Prepaid)\b/i.test(l)) ?? "";
  const courier = lines.find((l) => /^(Shadowfax|Valmo|Delhivery|Xpressbees|Ecom Express|Ekart|DTDC|Blue ?Dart|India Post)/i.test(l))?.split(/\s/)[0] ?? null;
  // Couriers print tracking numbers of very different lengths - Delhivery's are
  // 16 digits, Valmo's start VL, others run 11 to 22. The Meesho order number is
  // a long run of digits too and sits on its own line, so it is excluded by
  // value rather than by length; otherwise it would be read as the tracking
  // number and every parcel of that order would collapse into one.
  const orderDigits = rm[5]!.split("_")[0];
  const awb = lines.find((l) =>
    /^([A-Z]{2}\d{8,}[A-Z]*|VL\d{10,}|\d{11,22})$/.test(l) && l !== orderDigits) ?? null;

  const desc = lines.findIndex((l) => /^Description\s+HSN/i.test(l));
  let product: string | null = null, hsn: string | null = null;
  let gross: number | null = null, disc: number | null = null, taxable: number | null = null, tax: number | null = null, total: number | null = null;
  if (desc >= 0) {
    const pl: string[] = [];
    for (let i = desc + 1; i < lines.length; i++) {
      const l = lines[i]!;
      const m = l.match(/^(\d{4,8})\s+(\d+)\s+(Rs\.[\d.,]+)\s+(Rs\.[\d.,]+)\s+(Rs\.[\d.,]+)/);
      if (m) {
        hsn = m[1]!; gross = rs(m[3]); disc = rs(m[4]); taxable = rs(m[5]);
        const t = (lines[i + 1] ?? "").match(/(Rs\.[\d.,]+)\s+(Rs\.[\d.,]+)/);
        if (t) { tax = rs(t[1]); total = rs(t[2]); }
        break;
      }
      pl.push(l);
    }
    product = pl.join(" ").replace(/\*\*/g, "").replace(/\s+/g, " ").trim() || null;
  }

  const grand = text.match(/^Total\s+Rs\.[\d.,]+\s+(Rs\.[\d.,]+)/m)?.[1];
  const dest = after(/^Destination Code$/i);

  return completeAddress<ParsedOrder>({
    order_number: rm[5]!, marketplace: "Meesho",
    invoice_number: after(/^Invoice No\.?$/i) ?? null,
    order_date: dotDate(after(/^Order Date$/i)),
    invoice_date: dotDate(after(/^Invoice Date$/i)),
    awb, courier, route_code: dest ?? null,
    payment: /^COD/i.test(payLine) ? "COD" : /^Prepaid/i.test(payLine) ? "PREPAID" : "UNKNOWN",
    customer_name: name,
    address_raw: addr.join(" ").replace(/\s+/g, " ").trim() || null,
    city, state, pincode,
    sku: rm[1]!.trim(), product: product ?? rm[1]!.trim(), quantity: parseInt(rm[3]!, 10) || 1,
    amount: grand ? rs(grand) : total,
    purchase_order_number: after(/^Purchase Order No\.?$/i) ?? null,
    size: rm[2]!, color: rm[4] === "NA" ? null : rm[4]!, hsn,
    gross_amount: gross, discount: disc, taxable_value: taxable, tax_amount: tax,
    pickup_info: lines.find((l) => /Pickup/i.test(l)) ?? null,
    shipping_codes: payLine === "Exchange" ? "Exchange" : null,
    raw_pdf_text: text, page_number: pageNumber,
    extraction_method: "TEXT", extraction_confidence: 1, extraction_status: "OK", missing_fields: [],
  });
}

/* -------------------------------------------------------------------- Amazon */

/** 123-1234567-1234567 on the label, the invoice, or both. */
export const AMAZON_ORDER = /\b(\d{3}-\d{7}-\d{7})\b/;

export function splitAmazonSections(page: string): string[] {
  const idx: number[] = [];
  const seen = new Set<string>();
  for (const m of page.matchAll(/\b\d{3}-\d{7}-\d{7}\b/g)) {
    if (seen.has(m[0])) continue;
    seen.add(m[0]);
    idx.push(m.index ?? 0);
  }
  if (idx.length <= 1) return [page];
  const starts = idx.map((i, k) => (k === 0 ? 0 : page.lastIndexOf("\n", i) + 1));
  return starts.map((st, k) => page.slice(st, starts[k + 1] ?? page.length));
}

export function parseAmazonSection(text: string, pageNumber: number): ParsedOrder | null {
  const orderM = text.match(AMAZON_ORDER);
  if (!orderM) return null;
  const lines = text.split("\n").map((l) => l.trim());

  // Ship-to block: everything between the heading and the next heading.
  const start = lines.findIndex((l) => /^(Ship To|Shipping Address|Delivery Address|BILL TO\s*\/\s*SHIP TO)\s*:?\s*$/i.test(l));
  let name: string | null = null;
  const addrLines: string[] = [];
  let city: string | null = null, state: string | null = null, pincode: string | null = null;
  if (start >= 0) {
    for (let i = start + 1; i < lines.length; i++) {
      const l = lines[i]!;
      if (!l) continue;
      if (/^(Sold By|Seller|Tax Invoice|Invoice|Order Number|Shipped By|Declaration|HSN|SKU|Qty|Item)/i.test(l)) break;
      if (!name) { name = l.replace(/[,\s]+$/, "").trim(); continue; }
      // "City, STATE, 395006" or "City - 395006" or "STATE 395006 IN"
      const pm = l.match(/^(.*?)[,\s]+([A-Za-z ]{2,30}?)[,\s]+(\d{6})\b/) ?? l.match(/^(.*?)\s*-\s*(\d{6})\b/);
      if (pm) {
        if (pm.length >= 4) {
          city = pm[1]!.replace(/[,\s]+$/, "").trim() || null;
          const st = pm[2]!.trim();
          state = st.length <= 3 ? expandState(st) : st;
          pincode = pm[3]!;
        } else {
          city = pm[1]!.replace(/[,\s]+$/, "").trim() || null;
          pincode = pm[2]!;
        }
        break;
      }
      addrLines.push(l);
    }
  }
  if (!pincode) pincode = text.match(/\b(\d{6})\b(?!\d)/)?.[1] ?? null;

  const skuM = text.match(/\bSKU\s*(?:ID|Code)?\s*[:#]?\s*([A-Za-z0-9._\/-]{3,40})/i);
  const asinM = text.match(/\bASIN\s*[:#]?\s*([A-Z0-9]{10})\b/i);
  // Amazon tracking: a long alphanumeric after a tracking label, or an Amazon
  // Transportation Services barcode line.
  const awbM = text.match(/\b(?:AWB|Tracking(?:\s*(?:No\.?|ID|Number))?)\s*[:#]?\s*([A-Z0-9-]{8,25})\b/i)
    ?? text.match(/^\s*(BM[A-Z0-9]{8,}|[A-Z]{2}\d{9,}[A-Z]{0,2})\s*$/m);
  const courierM = text.match(/^((?:Amazon Transportation Services|Amazon Shipping|ATS|Delhivery|Shadowfax|Xpressbees|Ecom Express|Blue ?Dart|DTDC|India Post)[A-Za-z .]*)/im);
  const invM = text.match(/Invoice\s*(?:No\.?|Number)\s*[:#]?\s*([A-Z0-9\/-]{4,30})/i);
  const invDate = text.match(/Invoice\s*Date\s*[:#]?\s*([\d.\-\/]{8,10})/i)?.[1];
  const ordDate = text.match(/Order\s*Date\s*[:#]?\s*([\d.\-\/]{8,10})/i)?.[1];
  const totalM = text.match(/(?:TOTAL|Grand Total|Total Amount)\s*[:₹Rs. ]*([0-9][0-9.,]*)/i);
  const qtyM = text.match(/\bQ(?:t|ua)n?t?i?t?y?\b\s*[:#]?\s*(\d{1,3})\b/i);
  const hsnM = text.match(/HSN(?:\/SAC)?\s*[:#]?\s*(\d{4,8})/i);
  const sizeM = text.match(/\bSize\s*[:\-]\s*([A-Za-z0-9./ ]{1,12}?)(?:\s{2,}|\||\n|,|$)/i);
  const colorM = text.match(/\bColou?r\s*[:\-]\s*([A-Za-z ]{2,20}?)(?:\s{2,}|\||\n|,|$)/i);

  // Amazon India prints "Cash on Delivery" / "Prepaid" or nothing at all.
  const cod = /\b(cash\s*on\s*delivery|COD\b|Collect\s*(?:Rs|₹|INR))/i.test(text);
  const prepaid = /\b(prepaid|paid\s*online|do\s*not\s*collect)/i.test(text);

  // Product: the longest line that is not a label, between the item header and HSN.
  let product: string | null = null;
  const itemHdr = lines.findIndex((l) => /\b(Description|Item|Product)\b/i.test(l) && /\b(Qty|Quantity|Unit|Price|Amount)\b/i.test(l));
  if (itemHdr >= 0) {
    const block: string[] = [];
    for (let i = itemHdr + 1; i < Math.min(lines.length, itemHdr + 8); i++) {
      const l = lines[i]!;
      if (/^(HSN|Total|Shipping|TOTAL)/i.test(l)) break;
      if (l) block.push(l);
    }
    product = block.sort((a, b) => b.length - a.length)[0]?.replace(/\s{2,}/g, " ").trim() || null;
  }

  const dmy = (s: string | undefined) => {
    const m = s?.match(/(\d{2})[.\-\/](\d{2})[.\-\/](\d{4})/);
    if (!m) return null;
    const d = new Date(`${m[3]}-${m[2]}-${m[1]}T00:00:00+05:30`);
    return isNaN(d.getTime()) ? null : d.toISOString();
  };

  return completeAddress<ParsedOrder>({
    order_number: orderM[1]!,
    marketplace: "Amazon",
    invoice_number: invM?.[1]?.trim() ?? null,
    order_date: dmy(ordDate),
    invoice_date: dmy(invDate),
    awb: awbM?.[1]?.trim() ?? null,
    courier: courierM?.[1]?.replace(/\s+/g, " ").trim() ?? null,
    route_code: null,
    payment: cod ? "COD" : prepaid ? "PREPAID" : "UNKNOWN",
    customer_name: name,
    address_raw: addrLines.join(" ").replace(/\s+/g, " ").replace(/,{2,}/g, ",").trim() || null,
    city, state, pincode,
    sku: skuM?.[1]?.trim() ?? asinM?.[1] ?? null,
    product,
    quantity: Math.max(1, parseInt(qtyM?.[1] ?? "1", 10) || 1),
    amount: totalM ? num(totalM[1]) : null,
    purchase_order_number: null,
    size: sizeM?.[1]?.trim() || null,
    color: colorM?.[1]?.trim() || null,
    hsn: hsnM?.[1] ?? null,
    gross_amount: null, discount: null, taxable_value: null, tax_amount: null,
    pickup_info: null,
    shipping_codes: asinM ? `ASIN ${asinM[1]}` : null,
    raw_pdf_text: text, page_number: pageNumber,
    extraction_method: "TEXT", extraction_confidence: 1, extraction_status: "OK", missing_fields: [],
  });
}

/* --------------------------------------------------------------------- pages */

const ORDERISH = /(order|invoice|awb|ship|customer address|tracking|sku)/i;

export function parsePages(pages: string[]): { orders: ParsedOrder[]; issues: PageIssue[] } {
  const orders: ParsedOrder[] = [];
  const issues: PageIssue[] = [];
  pages.forEach((p, i) => {
    const pageNo = i + 1;
    if (!p.trim()) { issues.push({ page_number: pageNo, reason: "NO_TEXT", raw_pdf_text: "" }); return; }
    let found = 0;
    const mee = parseMeeshoPage(p, pageNo);
    if (mee) { orders.push(scoreExtraction(mee)); found++; }
    else {
      for (const sec of splitSections(p)) {
        const o = parseFlipkartSection(sec, pageNo);
        if (o) { orders.push(scoreExtraction(o)); found++; }
      }
      if (!found && AMAZON_ORDER.test(p)) {
        for (const sec of splitAmazonSections(p)) {
          const o = parseAmazonSection(sec, pageNo);
          if (o) { orders.push(scoreExtraction(o)); found++; }
        }
      }
    }
    if (!found && ORDERISH.test(p)) {
      issues.push({ page_number: pageNo, reason: "Order-like page but no order ID recognised", raw_pdf_text: p });
    }
  });
  return { orders, issues };
}
