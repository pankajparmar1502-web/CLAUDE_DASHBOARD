"use server";
import { revalidatePath } from "next/cache";
import { requireStaff } from "@/lib/auth";
import { db } from "@/lib/db-facade";
import { ATT_STATUSES } from "@/lib/attendance";

export type Result = { ok: boolean; message: string };

/**
 * A clock time typed in the office, turned into a real moment.
 *
 * The shop thinks in IST and the column holds UTC, so the offset is applied
 * here rather than left to whichever machine happens to run this.
 */
function istStamp(day: string, time: string): string | null {
  const t = time.trim();
  if (!t) return null;
  const m = t.match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return null;
  const h = Number(m[1]), min = Number(m[2]);
  if (h > 23 || min > 59) return null;
  return new Date(`${day}T${String(h).padStart(2, "0")}:${String(min).padStart(2, "0")}:00+05:30`).toISOString();
}

/**
 * Correcting a day by hand.
 *
 * Every hand-made row is marked `manual`, so the register always says whether
 * a time came off a phone at the gate or was typed afterwards. Overwriting
 * that distinction would make the whole record worth less.
 */
export async function saveAttendance(input: {
  id?: string; staff_name: string; work_date: string; status: string;
  in_time: string; out_time: string; note: string;
}): Promise<Result> {
  await requireStaff();

  const name = input.staff_name.trim();
  if (!name) return { ok: false, message: "Which person?" };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.work_date)) return { ok: false, message: "Pick a date." };
  if (!ATT_STATUSES.includes(input.status as (typeof ATT_STATUSES)[number])) {
    return { ok: false, message: "Pick a status." };
  }

  const inAt = istStamp(input.work_date, input.in_time);
  const outAt = istStamp(input.work_date, input.out_time);
  if (input.in_time.trim() && !inAt) return { ok: false, message: "In time should look like 09:30." };
  if (input.out_time.trim() && !outAt) return { ok: false, message: "Out time should look like 19:15." };
  if (inAt && outAt && outAt < inAt) return { ok: false, message: "Out time is before the in time." };

  const row = {
    staff_name: name,
    work_date: input.work_date,
    status: input.status,
    in_at: inAt,
    out_at: outAt,
    note: input.note.trim() || null,
    manual: true,
  };

  const d = db();
  if (input.id) {
    const { error } = await d.from("staff_attendance").update(row).eq("id", input.id);
    if (error) return { ok: false, message: error.message };
    revalidatePath("/attendance");
    return { ok: true, message: "Saved." };
  }

  // One row per person per day: a second entry for a day already recorded is
  // a correction of it, not another day.
  const { data: existing } = await d.from("staff_attendance")
    .select<{ id: string }>("id").eq("staff_name", name).eq("work_date", input.work_date).maybeSingle();

  const { error } = existing
    ? await d.from("staff_attendance").update(row).eq("id", existing.id)
    : await d.from("staff_attendance").insert(row);
  if (error) return { ok: false, message: error.message };

  revalidatePath("/attendance");
  return { ok: true, message: existing ? "That day was already recorded — updated it." : "Added." };
}

export async function deleteAttendance(id: string): Promise<Result> {
  await requireStaff();
  const { error } = await db().from("staff_attendance").delete().eq("id", id);
  if (error) return { ok: false, message: error.message };
  revalidatePath("/attendance");
  return { ok: true, message: "Removed." };
}
