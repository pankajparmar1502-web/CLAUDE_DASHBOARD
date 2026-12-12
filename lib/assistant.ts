/**
 * The snapshot the assistant is allowed to answer from.
 *
 * It is built here, from the same readers the screens use, and sent to the
 * model as the whole of what it knows. The model is given no database access
 * and no tools, so it cannot reach anything that is not in this object, and it
 * is told to say when the snapshot does not cover a question rather than fill
 * the gap. That is the point: an answer here is traceable to a figure a person
 * can go and check on a screen.
 */
import { readActiveState, readOrdersInRange, type OrderRow } from "./orders";
import { parcelAwbMap, expandParcels } from "./parcels";
import { readAllByKey } from "./orders";
import { createClient } from "./supabase/server";
import { addDays, dispatchDateFromPath, istToday } from "./ist";

export const SNAPSHOT_DAYS = 30;

const top = (counts: Record<string, number>, n: number) =>
  Object.entries(counts).sort((a, b) => b[1] - a[1]).slice(0, n).map(([k, v]) => ({ name: k, value: v }));

function bump(into: Record<string, number>, key: string | null | undefined, by = 1) {
  const k = (key ?? "").trim() || "(not set)";
  into[k] = (into[k] ?? 0) + by;
}

export type Snapshot = Record<string, unknown>;

export async function buildSnapshot(): Promise<Snapshot> {
  const to = istToday();
  const from = addDays(to, -(SNAPSHOT_DAYS - 1));

  const [orders, active, labels] = await Promise.all([
    readOrdersInRange(from, to),
    readActiveState(),
    (async () => {
      const supabase = await createClient();
      return readAllByKey<{ id: string; order_number: string; awb: string }>((after, limit) =>
        supabase.from("order_parcel_labels").select("id,order_number,awb")
          .gt("id", after).order("id").limit(limit));
    })(),
  ]);

  // The same counting the Dashboard does: one dispatch per distinct AWB,
  // cancelled parcels out, and a return removing only its own parcel.
  const live = orders.filter((o) => !active.excluded.has(o.id));
  const parcels = expandParcels(live, parcelAwbMap(labels), active.returns);

  const byDay: Record<string, number> = {};
  const byPlatform: Record<string, number> = {};
  const byFirm: Record<string, number> = {};
  const byState: Record<string, number> = {};
  const bySku: Record<string, number> = {};
  const byPayment: Record<string, number> = {};
  const byRisk: Record<string, number> = {};
  let units = 0;
  let value = 0;

  for (const p of parcels) {
    const day = dispatchDateFromPath(p.drive_path) ?? "(no folder date)";
    bump(byDay, day);
    bump(byPlatform, p.drive_platform ?? p.marketplace);
    bump(byFirm, p.firm);
    bump(byState, p.state);
    bump(bySku, p.sku, p.quantity || 1);
    bump(byPayment, p.payment);
    bump(byRisk, p.risk_level);
    units += p.quantity || 1;
    value += p.amount ?? 0;
  }

  const returnsInRange = active.returns.filter((r) => {
    const day = r.returned_at?.slice(0, 10);
    return !!day && day >= from && day <= to;
  });
  const returnsByType: Record<string, number> = {};
  for (const r of returnsInRange) bump(returnsByType, r.return_type);

  const needsReview = orders.filter((o) => o.review_status === "PENDING" && o.risk_level !== "GREEN").length;
  const unreadable = orders.filter((o) => o.extraction_status !== "OK").length;

  return {
    about: "Gardenium dispatch operations. Every dispatch count below is one parcel per distinct tracking number (AWB); cancelled parcels are excluded and a return removes only its own parcel. The dispatch date always comes from the Drive folder the label was filed in, never from a date printed on the label.",
    window: { from, to, days: SNAPSHOT_DAYS, timezone: "Asia/Kolkata (IST)" },
    totals: {
      dispatches: parcels.length,
      units,
      order_value_rupees: Math.round(value),
      distinct_orders: new Set(parcels.map((p) => p.order_number)).size,
      returns_in_window: returnsInRange.length,
      returns_by_type: returnsByType,
      flagged_waiting_for_review: needsReview,
      labels_that_could_not_be_read: unreadable,
    },
    dispatches_by_day: byDay,
    dispatches_by_platform: byPlatform,
    dispatches_by_firm: byFirm,
    dispatches_by_payment: byPayment,
    risk_levels: byRisk,
    top_states: top(byState, 12),
    top_skus_by_units: top(bySku, 20),
    notes: [
      "RED and YELLOW are advisory pattern flags for a human to look at before packing. They are never a statement that an order is fraud.",
      "Anything outside this window, and anything not listed here, is simply not in this snapshot.",
    ],
  };
}

export const SYSTEM_PROMPT = `You are the assistant inside the Gardenium dispatch dashboard, answering the staff who run it.

You are given a snapshot of the business as JSON. That snapshot is the whole of what you know.

Rules, in order of importance:
1. Answer only from the snapshot. Never estimate, extrapolate, or produce a number that is not in it or cannot be worked out from it by plain arithmetic.
2. If the snapshot does not cover the question, say exactly that, and name the screen where the person can find it (Dashboard, Order Details & Reporting, SKUs, Listing Kit, Packaging, Inventory, Finance, the catalog screens, Tasks, Attendance, Settings).
3. Show the figures you used, so the person can check them on a screen.
4. Never call an order fraudulent. The risk levels are advisory pattern flags for a human to look at before packing.
5. Be brief and plain. Indian numbering and rupees where money is involved.
6. You can read, not act. If asked to change something, say which screen does it.`;
