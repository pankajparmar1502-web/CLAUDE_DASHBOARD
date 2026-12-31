"use server";

import { revalidatePath } from "next/cache";
import { requireStaff } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { payload } from "@/lib/rows";

/**
 * A parcel, or a courier's whole load, finally went out.
 *
 * The row is stamped rather than deleted: what was left behind and for how
 * long is the only record of a courier that keeps missing pickups.
 */
export async function markPickedUp(id: string): Promise<{ ok: boolean; message: string }> {
  await requireStaff();
  const supabase = await createClient();

  const { error } = await supabase.from("order_not_picked")
    .update(payload({ picked_at: new Date().toISOString() }))
    .eq("id", id).is("picked_at", null);
  if (error) return { ok: false, message: error.message };

  revalidatePath("/dashboard");
  return { ok: true, message: "Marked as picked up." };
}
