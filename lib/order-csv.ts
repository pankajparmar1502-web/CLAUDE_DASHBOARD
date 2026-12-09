// Reading a marketplace order report. Used to load a past month that predates
// the dated Drive folders, and to pick up returns and cancellations the labels
// cannot know about.
import { gstinForFirm } from "./firms";

export const RETURN_DATE_PENDING = "RTO date pending";
export const returnDatePending = (r: { remark?: string | null }) => r.remark === RETURN_DATE_PENDING;

/** Minimal RFC-4180 reader: a quoted cell may hold commas, quotes and line breaks. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  const src = text.replace(/^﻿/, "");
  for (let i = 0; i < src.length; i++) {
    const c = src[i]!;
    if (quoted) {
      if (c === '"') { if (src[i + 1] === '"') { cell += '"'; i++; } else quoted = false; }
      else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") { row.push(cell); cell = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && src[i + 1] === "\n") i++;
      row.push(cell); cell = "";
      if (row.some((v) => v.trim() !== "")) rows.push(row);
      row = [];
    } else cell += c;
  }
  row.push(cell);
  if (row.some((v) => v.trim() !== "")) rows.push(row);
  return rows;
}

export type CsvReturn = { type: "RTO" | "CUSTOMER_RETURN"; date: string | null; remark: string | null };

export type CsvOrder = {
  order_number: string; awb: string | null; sku: string | null; product: string | null;
  quantity: number; amount: number | null; state: string | null;
  order_date: string; dispatch_date: string; status: string; ret: CsvReturn | null;
};

/** A cancelled or never-shipped parcel is not a dispatch; delivered, RTO, lost and exchanged ones are. */
export const isDispatchedStatus = (status: string) => status.trim() !== "" && !/cancel|pending|ready[_ ]?to[_ ]?ship|hold/i.test(status);
export const isCancelledStatus = (status: string) => /cancel/i.test(status);
export const isRtoStatus = (status: string) => /rto/i.test(status);

function isoDate(value: string): string | null {
  const v = value.trim();
  const iso = v.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  const dmy = v.match(/^(\d{1,2})[/.\-](\d{1,2})[/.\-](\d{4})/);
  const [y, m, d] = iso
    ? [Number(iso[1]), Number(iso[2]), Number(iso[3])]
    : dmy ? [Number(dmy[3]), Number(dmy[2]), Number(dmy[1])] : [0, 0, 0];
  const date = new Date(Date.UTC(y, m - 1, d));
  if (!y || date.getUTCFullYear() !== y || date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d) return null;
  return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

type Columns = Record<string, number>;

function readOrderFile(
  text: string,
  columns: Record<string, RegExp>,
  required: [string, string][],
  toOrder: (at: (key: string) => string, status: string) => CsvOrder | "skip" | "unreadable",
) {
  const [header, ...lines] = parseCsv(text);
  const heads = (header ?? []).map((h) => h.trim().toLowerCase());
  const c: Columns = Object.fromEntries(Object.entries(columns).map(([key, re]) => [key, heads.findIndex((h) => re.test(h))]));
  const missing = required.filter(([, key]) => (c[key] ?? -1) < 0).map(([name]) => name);

  const statusCounts: Record<string, number> = {};
  const importedCounts: Record<string, number> = {};
  const errors: string[] = [];
  const orders = new Map<string, CsvOrder>();
  let duplicates = 0;

  const done = () => {
    const list = [...orders.values()];
    const dates = list.filter((o) => o.dispatch_date).map((o) => o.dispatch_date).sort();
    return {
      orders: list, statusCounts, importedCounts, errors, duplicates, rows: lines.length,
      cancelled: list.filter((o) => isCancelledStatus(o.status)).length,
      dispatched: list.filter((o) => !isCancelledStatus(o.status)).length,
      returns: list.filter((o) => o.ret).length,
      from: dates[0] ?? null, to: dates[dates.length - 1] ?? null,
    };
  };

  if (missing.length) {
    errors.push(`This file is missing the column${missing.length > 1 ? "s" : ""}: ${missing.join(", ")}`);
    return done();
  }

  lines.forEach((line, index) => {
    const at = (key: string) => {
      const i = c[key] ?? -1;
      return i < 0 ? "" : (line[i] ?? "").replace(/"/g, "").trim();
    };
    const status = at("status") || "(blank)";
    statusCounts[status] = (statusCounts[status] ?? 0) + 1;
    const order = toOrder(at, status);
    if (order === "skip") return;
    if (order === "unreadable") {
      if (errors.length < 20) errors.push(`Row ${index + 2}: the order number, date or quantity could not be read`);
      return;
    }
    if (orders.has(order.order_number)) { duplicates++; return; }
    importedCounts[status] = (importedCounts[status] ?? 0) + 1;
    orders.set(order.order_number, order);
  });
  return done();
}

export type ParsedOrderFile = ReturnType<typeof readOrderFile>;

/** Meesho seller-panel order report. Dispatched and cancelled rows become orders; RTO rows also become returns, without a date. */
export function parseMeeshoOrderCsv(text: string): ParsedOrderFile {
  return readOrderFile(text,
    {
      status: /^reason for credit entry$/, order: /^sub order no/, date: /^order date$/,
      state: /^customer state$/, product: /^product name$/, sku: /^sku$/, qty: /^quantity$/,
      price: /^supplier discounted price/, awb: /^packet id$/,
    },
    [["Reason for Credit Entry", "status"], ["Sub Order No", "order"], ["Order Date", "date"], ["SKU", "sku"], ["Quantity", "qty"]],
    (at, status) => {
      if (!isDispatchedStatus(at("status")) && !isCancelledStatus(status)) return "skip";
      const order_number = at("order");
      const order_date = isoDate(at("date"));
      const quantity = Number(at("qty"));
      if (!order_number || !order_date || !Number.isInteger(quantity) || quantity < 1) return "unreadable";
      const price = Number(at("price"));
      return {
        order_number, awb: at("awb") || null, sku: at("sku") || null, product: at("product") || null, quantity,
        amount: at("price") && Number.isFinite(price) ? Math.round(price * quantity * 100) / 100 : null,
        state: at("state") || null, order_date,
        dispatch_date: isCancelledStatus(status) ? "" : order_date,
        status, ret: isRtoStatus(status) ? { type: "RTO", date: null, remark: null } : null,
      };
    });
}

/**
 * The Orders sheet of a Flipkart seller order report. A row is a dispatch once
 * it has a dispatched date. A RETURNED row that was never delivered is an RTO;
 * a delivered one is a customer return. The report carries no prices, so
 * amounts stay empty rather than being invented.
 */
export function parseFlipkartOrderCsv(text: string): ParsedOrderFile {
  return readOrderFile(text,
    {
      status: /^order_item_status$/, order: /^order_id$/, date: /^order_date$/, dispatched: /^dispatched_date$/,
      product: /^product_title$/, sku: /^sku$/, qty: /^quantity$/, awb: /^delivery_tracking_id$/,
      delivered: /^order_delivery_date$/, returned: /^order_return_approval_date$/,
      reason: /^return_reason$/, subReason: /^return_sub_reason$/,
    },
    [["order_item_status", "status"], ["order_id", "order"], ["order_date", "date"], ["dispatched_date", "dispatched"], ["sku", "sku"], ["quantity", "qty"]],
    (at, status) => {
      const cancelled = isCancelledStatus(status);
      const dispatch_date = cancelled ? "" : isoDate(at("dispatched"));
      if (!cancelled && (!isDispatchedStatus(at("status")) || !dispatch_date)) return "skip";
      const order_number = at("order");
      const order_date = isoDate(at("date"));
      const quantity = Number(at("qty"));
      if (!order_number || !order_date || !Number.isInteger(quantity) || quantity < 1) return "unreadable";
      const reasons = [...new Set([at("reason"), at("subReason")].filter(Boolean))].join(" / ").slice(0, 500);
      const ret: CsvReturn | null = /return/i.test(status)
        ? { type: isoDate(at("delivered")) ? "CUSTOMER_RETURN" : "RTO", date: isoDate(at("returned")), remark: reasons || null }
        : null;
      return {
        order_number,
        awb: at("awb").replace(/^[A-Za-z]{1,5}:\s*/, "") || null,
        sku: at("sku").replace(/^SKU:\s*/i, "").trim() || null,
        product: at("product") || null,
        quantity, amount: null, state: null, order_date,
        dispatch_date: dispatch_date ?? "", status, ret,
      };
    });
}

/**
 * Amazon order report ("Manage Orders" / "All Orders" export, tab separated).
 * Amazon publishes this with tab separators, which the reader handles by
 * converting to commas before parsing.
 */
export function parseAmazonOrderCsv(text: string): ParsedOrderFile {
  return readOrderFile(text,
    {
      status: /^(order-status|item-status)$/, order: /^amazon-order-id$/, date: /^purchase-date$/,
      product: /^product-name$/, sku: /^sku$/, qty: /^quantity(-purchased|-shipped)?$/,
      price: /^item-price$/, state: /^ship-state$/, awb: /^(tracking-id|tracking-number)$/,
    },
    [["order-status", "status"], ["amazon-order-id", "order"], ["purchase-date", "date"], ["sku", "sku"], ["quantity", "qty"]],
    (at, status) => {
      if (!isDispatchedStatus(at("status")) && !isCancelledStatus(status)) return "skip";
      const order_number = at("order");
      const order_date = isoDate(at("date"));
      const quantity = Number(at("qty"));
      if (!order_number || !order_date || !Number.isInteger(quantity) || quantity < 1) return "unreadable";
      const price = Number(at("price"));
      return {
        order_number, awb: at("awb") || null, sku: at("sku") || null, product: at("product") || null, quantity,
        amount: at("price") && Number.isFinite(price) ? Math.round(price * 100) / 100 : null,
        state: at("state") || null, order_date,
        dispatch_date: isCancelledStatus(status) ? "" : order_date,
        status, ret: /return/i.test(status) ? { type: "CUSTOMER_RETURN", date: null, remark: null } : null,
      };
    });
}

export type OrderFilePlatform = "Meesho" | "Flipkart" | "Amazon";

export function parseOrderFile(text: string, platform: OrderFilePlatform): ParsedOrderFile {
  if (platform === "Flipkart") return parseFlipkartOrderCsv(text);
  if (platform === "Amazon") {
    // Amazon exports are tab separated; commas inside a cell are left alone
    // because a tab-separated file does not quote them.
    const body = text.includes("\t") ? text.split("\n").map((l) => l.split("\t").map((c) => `"${c.replace(/"/g, '""')}"`).join(",")).join("\n") : text;
    return parseAmazonOrderCsv(body);
  }
  return parseMeeshoOrderCsv(text);
}

/** On its own return date, or held on the dispatch date and labelled as waiting for one. */
export function csvReturnFields(o: CsvOrder) {
  if (!o.ret) return null;
  return {
    return_type: o.ret.type, reason: "None", condition: null,
    remark: o.ret.date ? o.ret.remark : RETURN_DATE_PENDING,
    returned_at: `${o.ret.date ?? o.dispatch_date}T12:00:00+05:30`,
  };
}

export function csvExclusionFields(o: CsvOrder) {
  return isCancelledStatus(o.status)
    ? { reason: "Cancelled by customer / marketplace", remark: `Monthly order file: ${o.status}`, created_at: `${o.order_date}T12:00:00+05:30` }
    : null;
}

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/**
 * Orders get the same dated folder path a Drive import would have given them,
 * so every screen reads the dispatch date exactly one way: out of that path.
 */
export function csvOrderRows(
  orders: CsvOrder[],
  meta: { marketplace: OrderFilePlatform; firm: string; filename: string; source_file_id: string },
) {
  const file = meta.filename.replace(/\s*\/\s*/g, "-");
  return orders.map((o) => {
    const [y, m, d] = o.dispatch_date.split("-") as [string, string, string];
    const month = MONTHS[Number(m) - 1] ?? null;
    return {
      order_number: o.order_number, marketplace: meta.marketplace, awb: o.awb, sku: o.sku,
      product: o.product, quantity: o.quantity, amount: o.amount, state: o.state,
      order_date: `${o.order_date}T00:00:00+05:30`,
      firm: meta.firm, seller_gstin: gstinForFirm(meta.firm),
      drive_year: o.dispatch_date ? y : null,
      drive_month: month,
      drive_platform: meta.marketplace,
      drive_path: o.dispatch_date && month
        ? `${y} / ${month.toUpperCase()} / ${d}-${m}-${y} / ${meta.marketplace.toUpperCase()} / ${file}`
        : null,
      source_file_id: meta.source_file_id, source_pdf: file, extraction_method: "CSV",
    };
  });
}
