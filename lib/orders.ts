import { createClient } from "@/lib/supabase/server";
import { dispatchScope } from "@/lib/dispatch-scope";
import { dispatchDateFromPath } from "@/lib/ist";

/**
 * Rows per request.
 *
 * The REST layer caps a response at a thousand rows whatever limit is asked
 * for. Asking for five thousand therefore returned a thousand, which the loops
 * below read as "the table ended here" - every screen silently lost all but
 * its first thousand rows. The page size must match the cap, not exceed it.
 */
const PAGE = 1000;

/**
 * Read a whole table through the REST API, which hands back at most `PAGE`
 * rows per request.
 *
 * Still used for short reads and for anything narrowed by a filter. It walks
 * pages with an offset, which the database answers by counting past every row
 * it skips — fine for a few thousand rows, ruinous for a large table. For
 * those, use `readAllByKey`.
 */
/**
 * Read a whole table a page at a time.
 *
 * The query MUST carry a stable order on a unique column, or Postgres is free
 * to hand back the rows in a different order for each page: a row then lands
 * in two pages and is counted twice, while another is never read at all. That
 * is not theoretical - one Flipkart order read twice showed a settlement of
 * -1,526.92 against the -763.46 the file reported, exactly double.
 */
export async function readAll<T>(
  build: (from: number, to: number) => PromiseLike<unknown>,
  cap = 60000,
): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; from < cap; from += PAGE) {
    const res = (await build(from, from + PAGE - 1)) as { data: T[] | null; error: { message: string } | null };
    if (res.error) throw new Error(res.error.message);
    const rows = res.data ?? [];
    out.push(...rows);
    if (rows.length < PAGE) break;
  }
  return out;
}

/** The id a keyset read starts before; every real uuid sorts after it. */
export const FIRST_ID = "00000000-0000-0000-0000-000000000000";

/**
 * Read a whole table by walking its primary key instead of counting past rows.
 *
 * `range(20000, 20999)` on `orders` is a sequential scan of 21,000 rows every
 * time — measured at 2.4 seconds a page, and twenty-seven of those is how a
 * page of this dashboard used to spend its minute. Asking for `id > last`
 * instead is an index range scan: the same page comes back in under two
 * milliseconds, and the work no longer grows with how deep into the table the
 * read has reached.
 *
 * Pages follow one another by construction, so a row cannot be skipped or
 * served twice the way an unordered offset read can.
 */
export async function readAllByKey<T extends { id: string }>(
  build: (after: string, limit: number) => PromiseLike<unknown>,
  cap = 60000,
): Promise<T[]> {
  const out: T[] = [];
  let after = FIRST_ID;
  while (out.length < cap) {
    const res = (await build(after, PAGE)) as { data: T[] | null; error: { message: string } | null };
    if (res.error) throw new Error(res.error.message);
    const rows = res.data ?? [];
    out.push(...rows);
    // Stop only when the table is exhausted. A short page means the server
    // returned fewer rows than asked for, not that there are no more.
    if (!rows.length) break;
    after = rows[rows.length - 1]!.id;
  }
  return out;
}

/**
 * The columns a screen actually reads.
 *
 * Six more were being fetched for every one of thirty thousand orders on every
 * page load - invoice_date, gross_amount, discount, review_note, source_pdf
 * and ticket_issue - and nothing on any screen looked at them. They are still
 * in the table; they are simply not carried across the wire.
 */
export const ORDER_COLUMNS =
  "id,order_number,marketplace,firm,order_date,awb,courier,payment," +
  "customer_name,address_raw,address_norm,city,state,pincode,sku,product,size,color,hsn," +
  "quantity,amount,taxable_value,tax_amount,seller_gstin," +
  "risk_score,risk_level,risk_reasons,cluster_id,review_status," +
  "extraction_status,drive_year,drive_month,drive_platform,drive_path,page_number," +
  "ticket_id,ticket_status,seen_count,created_at";

export type OrderRow = {
  id: string; order_number: string; marketplace: string; firm: string | null;
  order_date: string | null; awb: string | null;
  courier: string | null; payment: string; customer_name: string | null;
  address_raw: string | null; address_norm: string | null; city: string | null;
  state: string | null; pincode: string | null; sku: string | null; product: string | null;
  size: string | null; color: string | null; hsn: string | null; quantity: number;
  amount: number | null;
  taxable_value: number | null; tax_amount: number | null; seller_gstin: string | null;
  risk_score: number; risk_level: string; risk_reasons: unknown; cluster_id: string | null;
  review_status: string; extraction_status: string;
  drive_year: string | null; drive_month: string | null; drive_platform: string | null;
  drive_path: string | null; page_number: number | null;
  ticket_id: string | null; ticket_status: string | null;
  seen_count: number; created_at: string;
};

/**
 * Orders whose Drive dispatch date falls in the range. The database filter is a
 * broad prefilter only; the folder date is re-checked in code, which is what
 * keeps a 26,000-row history fast without changing any total.
 */
/**
 * Just enough of an order to count dispatches by SKU.
 *
 * The orders table is 64 MB across 28,000 rows, most of it the raw text each
 * label was read from. Finance and Inventory need five small columns between
 * them and were pulling all forty-five, which was the bulk of their wait and
 * most of what pushed them past the statement timeout.
 */
export type OrderFact = {
  id: string; sku: string | null; marketplace: string | null;
  quantity: number | null; drive_path: string | null;
};

const FACT_COLUMNS = "id,sku,marketplace,quantity,drive_path";

export async function readOrderFacts(): Promise<OrderFact[]> {
  const supabase = await createClient();
  return readAllByKey<OrderFact & { id: string }>((after, limit) =>
    supabase.from("orders").select(FACT_COLUMNS).gt("id", after).order("id").limit(limit));
}

/**
 * The same four columns, for one span of dispatch dates.
 *
 * A short span is narrowed by dispatch_month first, so the database reads a
 * few hundred rows rather than every order there has ever been; a span wider
 * than a couple of months falls back to walking the lot by key.
 */
export async function readOrderFactsInRange(from: string, to: string): Promise<OrderFact[]> {
  const supabase = await createClient();
  const scope = dispatchScope(from, to);

  const rows = scope
    ? await readAllByKey<OrderFact & { id: string }>((after, limit) =>
        supabase.from("orders").select(FACT_COLUMNS).in("dispatch_month", scope.monthKeys)
          .gt("id", after).order("id").limit(limit))
        .catch(async () => readOrderFacts())
    : await readOrderFacts();

  return rows.filter((o) => {
    const day = dispatchDateFromPath(o.drive_path);
    return !!day && day >= from && day <= to;
  });
}

/**
 * The columns the dispatch report prints, and no others.
 *
 * The report was reading the full order row for every parcel in the range,
 * which carries address_norm, the risk reasons and a dozen fields it never
 * shows. On a month that is several megabytes of text pulled across for
 * nothing, and it is the slowest screen in the dashboard.
 */
export const REPORT_COLUMNS =
  "id,order_number,marketplace,firm,order_date,awb,courier,payment," +
  "customer_name,address_raw,city,state,pincode,sku,size,color,hsn," +
  "quantity,amount,taxable_value,tax_amount,seller_gstin," +
  "risk_level,drive_path,page_number";

export type ReportOrder = {
  id: string; order_number: string; marketplace: string | null; firm: string | null;
  order_date: string | null; awb: string | null; courier: string | null; payment: string | null;
  customer_name: string | null; address_raw: string | null; city: string | null;
  state: string | null; pincode: string | null; sku: string | null; size: string | null;
  color: string | null; hsn: string | null; quantity: number | null; amount: number | null;
  taxable_value: number | null; tax_amount: number | null; seller_gstin: string | null;
  risk_level: string | null; drive_path: string | null; page_number: number | null;
};

export async function readOrdersForReport(from: string, to: string): Promise<ReportOrder[]> {
  const supabase = await createClient();
  const scope = dispatchScope(from, to);

  const rows = await readAllByKey<ReportOrder & { id: string }>((after, limit) => {
    const q = supabase.from("orders").select(REPORT_COLUMNS);
    const narrowed = scope?.monthKeys.length ? q.in("dispatch_month", scope.monthKeys) : q;
    return narrowed.gt("id", after).order("id").limit(limit);
  });

  return rows.filter((o) => {
    const day = dispatchDateFromPath(o.drive_path);
    return !!day && day >= from && day <= to;
  });
}

export async function readOrdersInRange(from: string, to: string): Promise<OrderRow[]> {
  const supabase = await createClient();
  const scope = dispatchScope(from, to);

  const rows = scope
    ? await readAllByKey<OrderRow & { id: string }>((after, limit) =>
        supabase.from("orders").select(ORDER_COLUMNS).in("dispatch_month", scope.monthKeys)
          .gt("id", after).order("id").limit(limit))
        .catch(async () => readAllOrders())
    : await readAllOrders();

  return rows.filter((o) => {
    const day = dispatchDateFromPath(o.drive_path);
    return !!day && day >= from && day <= to;
  });
}

/** Every order ever dispatched, walked by primary key. */
export async function readAllOrders(): Promise<OrderRow[]> {
  const supabase = await createClient();
  return readAllByKey<OrderRow>((after, limit) =>
    supabase.from("orders").select(ORDER_COLUMNS).gt("id", after).order("id").limit(limit));
}

export type ActiveState = {
  excluded: Set<string>;
  returnedOrderIds: Set<string>;
  returns: { order_id: string; awb: string | null; restored_at: string | null; return_type: string; returned_at: string; condition: string | null }[];
};

/**
 * Cancelled and returned parcels are never deleted - they are filtered out of
 * totals.
 *
 * Given the orders on screen, only their exclusions and returns are read. A
 * screen showing one day was pulling every exclusion and every return ever
 * recorded, which is several round trips for a few rows that matter.
 */
/**
 * Returns by the day they came back, whatever day they went out.
 *
 * A parcel is almost never returned in the same range it was dispatched in,
 * so reading returns through the orders of the range hid every one of them:
 * pick the dispatch week and the return is too late, pick the return week and
 * the order is not there. The returns are read on their own dates instead.
 */
export async function readReturnsInRange(from: string, to: string): Promise<ActiveState["returns"]> {
  const supabase = await createClient();
  return readAll<ActiveState["returns"][number]>((a, b) =>
    supabase.from("order_returns")
      .select("order_id,awb,restored_at,return_type,returned_at,condition")
      .is("restored_at", null)
      .gte("returned_at", `${from}T00:00:00+05:30`)
      .lte("returned_at", `${to}T23:59:59+05:30`)
      .order("id").range(a, b));
}

export async function readActiveState(orderIds?: string[]): Promise<ActiveState> {
  const supabase = await createClient();

  if (orderIds && orderIds.length <= 2000) {
    if (!orderIds.length) return { excluded: new Set(), returnedOrderIds: new Set(), returns: [] };
    const [ex, rt] = await Promise.all([
      supabase.from("order_exclusions").select("order_id").is("restored_at", null).in("order_id", orderIds),
      supabase.from("order_returns").select("order_id,awb,restored_at,return_type,returned_at,condition")
        .is("restored_at", null).in("order_id", orderIds),
    ]);
    const exRows = (ex.data ?? []) as { order_id: string | null }[];
    const rtRows = (rt.data ?? []) as ActiveState["returns"];
    return {
      excluded: new Set(exRows.map((r) => r.order_id).filter((v): v is string => !!v)),
      returnedOrderIds: new Set(rtRows.map((r) => r.order_id)),
      returns: rtRows,
    };
  }

  const [ex, rt] = await Promise.all([
    readAll<{ order_id: string | null }>((a, b) =>
      supabase.from("order_exclusions").select("order_id").is("restored_at", null).order("id").range(a, b)),
    readAll<ActiveState["returns"][number]>((a, b) =>
      supabase.from("order_returns").select("order_id,awb,restored_at,return_type,returned_at,condition").is("restored_at", null).order("id").range(a, b)),
  ]);
  return {
    excluded: new Set(ex.map((r) => r.order_id).filter((v): v is string => !!v)),
    returnedOrderIds: new Set(rt.map((r) => r.order_id)),
    returns: rt,
  };
}

export type ParcelLabel = { order_number: string; awb: string; platform: string; drive_path: string | null };

/**
 * Parcel labels for one dispatch range.
 *
 * Labels carry the same Drive folder path the orders do, so the same prefilter
 * narrows them. Reading every label ever recorded to show a single day meant a
 * dozen sequential round trips before the screen could render.
 *
 * A range longer than the prefilter can express falls back to the full read.
 */
export async function readParcelLabelsInRange(from: string, to: string): Promise<ParcelLabel[]> {
  const supabase = await createClient();
  const scope = dispatchScope(from, to);
  const columns = "order_number,awb,platform,drive_path";
  if (!scope) {
    return readAllByKey<ParcelLabel & { id: string }>((after, limit) =>
      supabase.from("order_parcel_labels").select(`id,${columns}`)
        .gt("id", after).order("id").limit(limit));
  }
  const rows = await readAllByKey<ParcelLabel & { id: string }>((after, limit) =>
    supabase.from("order_parcel_labels").select(`id,${columns}`).in("dispatch_month", scope.monthKeys)
      .gt("id", after).order("id").limit(limit));
  // The month prefilter is deliberately wider than the range, and a parcel map
  // is keyed on order number alone — so an order dispatched twice in the same
  // month would otherwise lend its other day's tracking number to this one.
  // The folder date decides, exactly as it does for orders.
  return rows.filter((l) => {
    const day = dispatchDateFromPath(l.drive_path);
    return !!day && day >= from && day <= to;
  });
}

/** Every label, for the places that genuinely need all of them. */
export async function readParcelLabels(): Promise<ParcelLabel[]> {
  const supabase = await createClient();
  const rows = await readAllByKey<ParcelLabel & { id: string }>((after, limit) =>
    supabase.from("order_parcel_labels").select("id,order_number,awb,platform,drive_path")
      .gt("id", after).order("id").limit(limit));
  return rows;
}

/**
 * Orders by id, however old. A return or a cancellation can belong to an order
 * dispatched long before the range being looked at, so its details are fetched
 * rather than left blank on the screen.
 */
export async function readOrdersByIds(ids: string[]): Promise<OrderRow[]> {
  const unique = [...new Set(ids.filter(Boolean))];
  if (!unique.length) return [];
  const supabase = await createClient();
  const out: OrderRow[] = [];
  for (let i = 0; i < unique.length; i += 200) {
    const part = unique.slice(i, i + 200);
    const res = (await supabase.from("orders").select(ORDER_COLUMNS).in("id", part)) as unknown as
      { data: OrderRow[] | null; error: { message: string } | null };
    if (res.error) throw new Error(res.error.message);
    out.push(...(res.data ?? []));
  }
  return out;
}
