import { createClient } from "@/lib/supabase/server";
import { dispatchScope } from "@/lib/dispatch-scope";
import { dispatchDateFromPath } from "@/lib/ist";

const PAGE = 1000;
// How many of those pages to ask for at once once we know there are more.
const LANES = 8;

/**
 * Read a whole table through the REST API, which hands back at most `PAGE`
 * rows per request.
 *
 * Walking those pages one after another is what made Finance slow: 46,549
 * settlement lines is 47 requests, and each one waits for the last. The first
 * page is still fetched alone — most tables here fit in it and should cost
 * exactly one request — and only once that comes back full are the remaining
 * windows asked for in parallel, `LANES` at a time.
 *
 * Pages are contiguous, so a short page means the data ran out; everything
 * after it in the same batch is empty and appending in order stays correct.
 */
export async function readAll<T>(
  build: (from: number, to: number) => PromiseLike<unknown>,
  cap = 60000,
): Promise<T[]> {
  type Res = { data: T[] | null; error: { message: string } | null };
  const take = (r: unknown): T[] => {
    const res = r as Res;
    if (res.error) throw new Error(res.error.message);
    return res.data ?? [];
  };

  const out: T[] = [];
  const first = take(await build(0, PAGE - 1));
  out.push(...first);
  if (first.length < PAGE) return out;

  for (let start = PAGE; start < cap; start += PAGE * LANES) {
    const windows = [];
    for (let i = 0; i < LANES; i++) {
      const from = start + i * PAGE;
      if (from >= cap) break;
      windows.push(build(from, from + PAGE - 1));
    }
    if (!windows.length) break;

    let ended = false;
    for (const rows of (await Promise.all(windows)).map(take)) {
      out.push(...rows);
      if (rows.length < PAGE) ended = true;
    }
    if (ended) break;
  }
  return out;
}

export const ORDER_COLUMNS =
  "id,order_number,marketplace,firm,order_date,invoice_date,awb,courier,payment," +
  "customer_name,address_raw,address_norm,city,state,pincode,sku,product,size,color,hsn," +
  "quantity,amount,gross_amount,discount,taxable_value,tax_amount,seller_gstin," +
  "risk_score,risk_level,risk_reasons,cluster_id,review_status,review_note," +
  "extraction_status,drive_year,drive_month,drive_platform,drive_path,page_number," +
  "source_pdf,ticket_id,ticket_status,ticket_issue,seen_count,created_at";

export type OrderRow = {
  id: string; order_number: string; marketplace: string; firm: string | null;
  order_date: string | null; invoice_date: string | null; awb: string | null;
  courier: string | null; payment: string; customer_name: string | null;
  address_raw: string | null; address_norm: string | null; city: string | null;
  state: string | null; pincode: string | null; sku: string | null; product: string | null;
  size: string | null; color: string | null; hsn: string | null; quantity: number;
  amount: number | null; gross_amount: number | null; discount: number | null;
  taxable_value: number | null; tax_amount: number | null; seller_gstin: string | null;
  risk_score: number; risk_level: string; risk_reasons: unknown; cluster_id: string | null;
  review_status: string; review_note: string | null; extraction_status: string;
  drive_year: string | null; drive_month: string | null; drive_platform: string | null;
  drive_path: string | null; page_number: number | null; source_pdf: string | null;
  ticket_id: string | null; ticket_status: string | null; ticket_issue: string | null;
  seen_count: number; created_at: string;
};

/**
 * Orders whose Drive dispatch date falls in the range. The database filter is a
 * broad prefilter only; the folder date is re-checked in code, which is what
 * keeps a 26,000-row history fast without changing any total.
 */
export async function readOrdersInRange(from: string, to: string): Promise<OrderRow[]> {
  const supabase = await createClient();
  const scope = dispatchScope(from, to);

  const rows = scope
    ? await readAll<OrderRow>((a, b) =>
        supabase.from("orders").select(ORDER_COLUMNS).in("dispatch_month", scope.monthKeys).range(a, b))
        .catch(async () => readAll<OrderRow>((a, b) => supabase.from("orders").select(ORDER_COLUMNS).range(a, b)))
    : await readAll<OrderRow>((a, b) => supabase.from("orders").select(ORDER_COLUMNS).range(a, b));

  return rows.filter((o) => {
    const day = dispatchDateFromPath(o.drive_path);
    return !!day && day >= from && day <= to;
  });
}

export type ActiveState = {
  excluded: Set<string>;
  returnedOrderIds: Set<string>;
  returns: { order_id: string; awb: string | null; restored_at: string | null; return_type: string; returned_at: string; condition: string | null }[];
};

/** Cancelled and returned parcels are never deleted - they are filtered out of totals. */
export async function readActiveState(): Promise<ActiveState> {
  const supabase = await createClient();
  const [ex, rt] = await Promise.all([
    readAll<{ order_id: string | null }>((a, b) =>
      supabase.from("order_exclusions").select("order_id").is("restored_at", null).range(a, b)),
    readAll<ActiveState["returns"][number]>((a, b) =>
      supabase.from("order_returns").select("order_id,awb,restored_at,return_type,returned_at,condition").is("restored_at", null).range(a, b)),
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
    return readAll((a, b) => supabase.from("order_parcel_labels").select(columns).range(a, b));
  }
  const rows = await readAll<ParcelLabel>((a, b) =>
    supabase.from("order_parcel_labels").select(columns).in("dispatch_month", scope.monthKeys).range(a, b));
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
  return readAll((a, b) =>
    supabase.from("order_parcel_labels").select("order_number,awb,platform,drive_path").range(a, b));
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
