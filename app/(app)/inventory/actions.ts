"use server";
import { revalidatePath } from "next/cache";
import { requireStaff } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { payload } from "@/lib/rows";

type Result = { ok: boolean; message: string };

const UNITS = ["kg", "litre", "pcs", "box"] as const;
const KINDS = ["purchase", "adjust", "damage"] as const;
type Kind = (typeof KINDS)[number];

const num = (v: FormDataEntryValue | null) => {
  const n = Number(String(v ?? "").trim());
  return Number.isFinite(n) ? n : NaN;
};

/**
 * Stock is never stored as a single number — it is added up from what came in,
 * what went out and what was dispatched. So "add stock" means recording the
 * movement that caused it, with the date it happened on, and the running total
 * follows from that.
 *
 * `purchase` is stock arriving and `damage` is stock lost; both are recorded as
 * a positive amount and the sign is applied when the total is worked out.
 * `adjust` is the one that carries its own sign, for a stock count that came
 * out above or below what the dashboard thought.
 */
export async function addMovement(form: FormData): Promise<Result> {
  const staff = await requireStaff();
  const itemId = String(form.get("item_id") ?? "").trim();
  const kind = String(form.get("kind") ?? "") as Kind;
  const date = String(form.get("movement_date") ?? "").trim();
  const note = String(form.get("note") ?? "").trim();
  let qty = num(form.get("qty"));

  if (!itemId) return { ok: false, message: "Pick an item first." };
  if (!KINDS.includes(kind)) return { ok: false, message: "Pick stock in, damage or a correction." };
  if (!date) return { ok: false, message: "A movement needs the date it happened on." };
  if (!Number.isFinite(qty) || qty === 0) return { ok: false, message: "Enter a quantity other than zero." };

  // Stock in and damage are amounts, not directions: a minus sign there is
  // almost certainly a slip, and silently honouring it would move stock the
  // wrong way.
  if (kind !== "adjust") qty = Math.abs(qty);

  const supabase = await createClient();

  // A double-click or a retried request used to land the same movement twice,
  // and stock is a running total, so it silently doubled. An identical entry
  // within the last minute is almost certainly that, not two real deliveries.
  const { data: recent } = await supabase
    .from("inventory_movements").select("id")
    .eq("item_id", itemId).eq("kind", kind).eq("movement_date", date).eq("qty", qty)
    .gte("created_at", new Date(Date.now() - 60_000).toISOString())
    .limit(1);
  if (recent?.length) {
    return { ok: false, message: "That exact movement was just recorded — nothing added a second time." };
  }

  const { error } = await supabase.from("inventory_movements").insert(payload({
    item_id: itemId, movement_date: date, qty, kind,
    note: note || null, created_by: staff.id ?? null,
  }));
  if (error) return { ok: false, message: error.message };

  revalidatePath("/inventory");
  const word = kind === "purchase" ? "added" : kind === "damage" ? "written off" : "corrected by";
  return { ok: true, message: `Stock ${word} ${Math.abs(qty)}.` };
}

/** Remove a movement that was entered by mistake. The running total follows. */
export async function deleteMovement(id: string): Promise<Result> {
  await requireStaff();
  const supabase = await createClient();
  const { error } = await supabase.from("inventory_movements").delete().eq("id", id);
  if (error) return { ok: false, message: error.message };
  revalidatePath("/inventory");
  return { ok: true, message: "Movement removed." };
}

/**
 * A new thing to hold stock of.
 *
 * `tracking_from` is the day counting starts: dispatches before it are ignored,
 * so an item can be introduced today without the whole dispatch history
 * draining it to a negative number.
 */
export async function addItem(form: FormData): Promise<Result> {
  await requireStaff();
  const name = String(form.get("name") ?? "").trim();
  const unit = String(form.get("unit") ?? "").trim();
  const trackingFrom = String(form.get("tracking_from") ?? "").trim();
  const lowStock = num(form.get("low_stock"));
  const bagSize = String(form.get("bag_size") ?? "").trim();

  if (!name) return { ok: false, message: "Give the item a name." };
  if (!UNITS.includes(unit as (typeof UNITS)[number])) return { ok: false, message: "Pick kg, litre, pcs or box." };
  if (!trackingFrom) return { ok: false, message: "Pick the date to start counting from." };

  const supabase = await createClient();
  const { error } = await supabase.from("inventory_items").insert(payload({
    name, unit, tracking_from: trackingFrom,
    low_stock: Number.isFinite(lowStock) && lowStock >= 0 ? lowStock : 0,
    bag_size: bagSize && Number(bagSize) > 0 ? Number(bagSize) : null,
  }));
  if (error) {
    return { ok: false, message: error.message.includes("duplicate") ? `${name} is already tracked.` : error.message };
  }
  revalidatePath("/inventory");
  return { ok: true, message: `${name} is now tracked.` };
}

/**
 * What one dispatched unit of a Master SKU takes out of an item.
 *
 * A 6" pot SKU takes one pot; a potting-mix SKU might take 0.9 kg of
 * vermicompost. Without a link, dispatching that SKU never touches this item's
 * stock, which is why an unlinked item is flagged on the screen.
 */
export async function linkSku(form: FormData): Promise<Result> {
  await requireStaff();
  const itemId = String(form.get("item_id") ?? "").trim();
  const sku = String(form.get("sku") ?? "").trim();
  const per = num(form.get("qty_per_unit"));

  if (!itemId || !sku) return { ok: false, message: "Pick an item and a Master SKU." };
  if (!Number.isFinite(per) || per <= 0) return { ok: false, message: "One dispatched unit has to take more than zero." };

  const supabase = await createClient();
  const { error } = await supabase.from("inventory_sku_links")
    .upsert(payload({ item_id: itemId, sku, qty_per_unit: per }), { onConflict: "sku,item_id" });
  if (error) return { ok: false, message: error.message };
  revalidatePath("/inventory");
  return { ok: true, message: `${sku} now takes ${per} per dispatched unit.` };
}

export async function unlinkSku(itemId: string, sku: string): Promise<Result> {
  await requireStaff();
  const supabase = await createClient();
  const { error } = await supabase.from("inventory_sku_links").delete().eq("item_id", itemId).eq("sku", sku);
  if (error) return { ok: false, message: error.message };
  revalidatePath("/inventory");
  return { ok: true, message: `${sku} unlinked.` };
}
