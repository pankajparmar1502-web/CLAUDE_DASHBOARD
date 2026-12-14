"use server";
import { revalidatePath } from "next/cache";
import { requireStaff } from "@/lib/auth";
import { db } from "@/lib/db-facade";
import { normAwb } from "@/lib/parcels";

export type MarkResult = { ok: boolean; message: string; added: number; missing: string[] };


type Found = { id: string; order_number: string; awb: string | null };

/** Accepts order numbers and tracking numbers mixed together, comma or newline separated. */
function split(raw: string): string[] {
  return [...new Set(raw.split(/[\s,;]+/).map((x) => x.trim()).filter(Boolean))];
}

/** Finds each entry by order number or by tracking number, and says which it could not place. */
async function lookup(keys: string[]) {
  const d = db();
  const found = new Map<string, Found>();
  const hit = new Set<string>();

  for (let i = 0; i < keys.length; i += 100) {
    const part = keys.slice(i, i + 100);
    const upper = part.map((k) => normAwb(k));
    const [byOrder, byAwb] = await Promise.all([
      d.from("orders").select<Found[]>("id, order_number, awb").in("order_number", part),
      d.from("orders").select<Found[]>("id, order_number, awb").in("awb", upper),
    ]);
    if (byOrder.error || byAwb.error) throw new Error(byOrder.error?.message ?? byAwb.error?.message ?? "Lookup failed");
    for (const row of [...(byOrder.data ?? []), ...(byAwb.data ?? [])]) {
      found.set(row.id, row);
      hit.add(normAwb(row.order_number));
      if (row.awb) hit.add(normAwb(row.awb));
    }
  }

  // A parcel label carries its own tracking number, so an order shipped in more
  // than one box has tracking numbers that never reach the orders table. Anything
  // still unplaced is looked for there, then resolved back to its order.
  let unplaced = keys.filter((k) => !hit.has(normAwb(k)));
  if (unplaced.length) {
    const labels: { order_number: string; awb: string }[] = [];
    for (let i = 0; i < unplaced.length; i += 100) {
      const upper = unplaced.slice(i, i + 100).map((k) => normAwb(k));
      const { data, error } = await d.from("order_parcel_labels")
        .select<{ order_number: string | null; awb: string | null }[]>("order_number, awb").in("awb", upper);
      if (error) throw new Error(error.message);
      for (const row of data ?? []) {
        if (row.order_number && row.awb) labels.push({ order_number: row.order_number, awb: row.awb });
      }
    }

    const numbers = [...new Set(labels.map((l) => l.order_number))];
    const placed = new Set<string>();
    for (let i = 0; i < numbers.length; i += 100) {
      const { data, error } = await d.from("orders")
        .select<Found[]>("id, order_number, awb").in("order_number", numbers.slice(i, i + 100));
      if (error) throw new Error(error.message);
      for (const row of data ?? []) {
        found.set(row.id, row);
        placed.add(row.order_number);
        hit.add(normAwb(row.order_number));
        if (row.awb) hit.add(normAwb(row.awb));
      }
    }

    // The label's own tracking number counts as placed once its order is in hand.
    for (const l of labels) if (placed.has(l.order_number)) hit.add(normAwb(l.awb));
    unplaced = unplaced.filter((k) => !hit.has(normAwb(k)));
  }

  return { rows: [...found.values()], missing: unplaced };
}

/** Orders that already carry an open entry in that table are skipped, never doubled. */
async function openAlready(table: string, ids: string[]) {
  const d = db();
  const open = new Set<string>();
  for (let i = 0; i < ids.length; i += 100) {
    const { data, error } = await d.from(table)
      .select<{ order_id: string | null }[]>("order_id").in("order_id", ids.slice(i, i + 100)).is("restored_at", null);
    if (error) throw new Error(error.message);
    for (const row of data ?? []) if (row.order_id) open.add(row.order_id);
  }
  return open;
}

export async function addCancellations(input: { keys: string; reason: string; remark: string }): Promise<MarkResult> {
  const staff = await requireStaff();
  const keys = split(input.keys);
  if (!keys.length) return { ok: false, message: "Enter at least one order number or tracking number.", added: 0, missing: [] };

  try {
    const { rows, missing } = await lookup(keys);
    const open = await openAlready("order_exclusions", rows.map((r) => r.id));
    const fresh = rows.filter((r) => !open.has(r.id));

    if (fresh.length) {
      const { error } = await db().from("order_exclusions").insert(fresh.map((r) => ({
        order_id: r.id, order_number: r.order_number, awb: r.awb,
        reason: input.reason, remark: input.remark.trim() || null, marked_by: staff.id,
      })));
      if (error) throw new Error(error.message);
    }

    revalidatePath("/reports");
    revalidatePath("/dashboard");
    const skipped = rows.length - fresh.length;
    return {
      ok: true, added: fresh.length, missing,
      message: [
        `${fresh.length} cancelled`,
        skipped ? `${skipped} already cancelled` : "",
        missing.length ? `${missing.length} not found` : "",
      ].filter(Boolean).join(", "),
    };
  } catch (e) {
    return { ok: false, message: e instanceof Error ? e.message : "Could not save", added: 0, missing: [] };
  }
}

export async function addReturns(input: {
  keys: string; type: string; reason: string; condition: string; remark: string; receivedOn: string;
}): Promise<MarkResult> {
  const staff = await requireStaff();
  const keys = split(input.keys);
  if (!keys.length) return { ok: false, message: "Enter at least one order number or tracking number.", added: 0, missing: [] };

  try {
    const { rows, missing } = await lookup(keys);
    const open = await openAlready("order_returns", rows.map((r) => r.id));
    const fresh = rows.filter((r) => !open.has(r.id));

    // Noon IST, so the day a return is recorded cannot slip either side of midnight.
    const day = /^\d{4}-\d{2}-\d{2}$/.test(input.receivedOn) ? input.receivedOn : new Date().toISOString().slice(0, 10);

    if (fresh.length) {
      const { error } = await db().from("order_returns").insert(fresh.map((r) => ({
        order_id: r.id, order_number: r.order_number, awb: r.awb,
        return_type: input.type, reason: input.reason, condition: input.condition,
        remark: input.remark.trim() || null,
        returned_at: `${day}T12:00:00+05:30`,
        marked_by: staff.id, marked_by_email: staff.email || null,
      })));
      if (error) throw new Error(error.message);
    }

    revalidatePath("/reports");
    revalidatePath("/dashboard");
    revalidatePath("/inventory");
    const skipped = rows.length - fresh.length;
    return {
      ok: true, added: fresh.length, missing,
      message: [
        `${fresh.length} marked returned`,
        skipped ? `${skipped} already returned` : "",
        missing.length ? `${missing.length} not found` : "",
      ].filter(Boolean).join(", "),
    };
  } catch (e) {
    return { ok: false, message: e instanceof Error ? e.message : "Could not save", added: 0, missing: [] };
  }
}

/**
 * Undo. The row is kept and stamped restored_at rather than deleted, so a
 * mistaken entry can be taken back without losing the record that it happened.
 */
export async function restoreForOrder(
  table: "order_exclusions" | "order_returns",
  orderId: string,
): Promise<{ ok: boolean; message: string }> {
  await requireStaff();
  const { error } = await db().from(table)
    .update({ restored_at: new Date().toISOString() })
    .eq("order_id", orderId).is("restored_at", null);
  if (error) return { ok: false, message: error.message };
  revalidatePath("/reports");
  revalidatePath("/dashboard");
  revalidatePath("/inventory");
  return { ok: true, message: table === "order_returns" ? "Return taken back." : "Cancellation taken back." };
}

export type SaleResult = { ok: boolean; message: string };

/**
 * A counter sale. It carries no marketplace, no tracking number and no label,
 * so it is recorded here by hand and counted separately from dispatches —
 * which is why the Evergreen total adds it to the Flipkart revenue rather than
 * folding it in.
 */
export async function addShopSale(input: {
  saleDate: string; sku: string; category: string; qty: string; amount: string;
  customer: string; note: string;
}): Promise<SaleResult> {
  const staff = await requireStaff();

  const sku = input.sku.trim();
  const qty = Number(input.qty);
  const amount = Number(input.amount);

  if (!sku) return { ok: false, message: "Enter the SKU." };
  if (!Number.isInteger(qty) || qty < 1) return { ok: false, message: "Quantity must be a whole number, 1 or more." };
  if (!Number.isFinite(amount) || amount < 0) return { ok: false, message: "Enter the amount." };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.saleDate)) return { ok: false, message: "Pick the date of the sale." };

  const { error } = await db().from("shop_sales").insert({
    sale_date: input.saleDate,
    sku,
    category: input.category.trim() || "Uncategorized",
    qty,
    amount,
    customer_name: input.customer.trim() || null,
    note: input.note.trim() || null,
    created_by: staff.id,
    created_by_email: staff.email || null,
  });
  if (error) return { ok: false, message: error.message };

  revalidatePath("/reports");
  revalidatePath("/dashboard");
  revalidatePath("/inventory");
  return { ok: true, message: "Sale added." };
}

export async function deleteShopSale(id: string): Promise<SaleResult> {
  await requireStaff();
  const { error } = await db().from("shop_sales").delete().eq("id", id);
  if (error) return { ok: false, message: error.message };
  revalidatePath("/reports");
  revalidatePath("/dashboard");
  revalidatePath("/inventory");
  return { ok: true, message: "Removed." };
}
