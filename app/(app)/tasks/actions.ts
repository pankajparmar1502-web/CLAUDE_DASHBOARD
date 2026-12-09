"use server";
import { revalidatePath } from "next/cache";
import { requireStaff } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { payload } from "@/lib/rows";

export async function addTask(form: FormData): Promise<{ ok: boolean; message: string }> {
  const staff = await requireStaff();
  const title = String(form.get("title") ?? "").trim();
  const assigned_to = String(form.get("assigned_to") ?? "");
  const priority = String(form.get("priority") ?? "Normal");
  const due = String(form.get("due_date") ?? "");
  if (!title) return { ok: false, message: "Give the task a title." };
  if (!assigned_to) return { ok: false, message: "Choose who it is for." };

  const supabase = await createClient();
  const { error } = await supabase.from("tasks").insert(payload({
    title, assigned_to, priority,
    due_date: due || null,
    notes: String(form.get("notes") ?? "").trim(),
    created_by: staff.id,
  }));
  if (error) return { ok: false, message: error.message };
  revalidatePath("/tasks");
  return { ok: true, message: "Task added." };
}

export async function setTaskStatus(id: string, status: "Pending" | "In Progress" | "Completed"): Promise<{ ok: boolean; message: string }> {
  await requireStaff();
  const supabase = await createClient();
  const { error } = await supabase.from("tasks").update(payload({
    status, completed_at: status === "Completed" ? new Date().toISOString() : null,
  })).eq("id", id);
  if (error) return { ok: false, message: error.message };
  revalidatePath("/tasks");
  return { ok: true, message: `Marked ${status.toLowerCase()}.` };
}

export async function deleteTask(id: string): Promise<{ ok: boolean; message: string }> {
  await requireStaff();
  const supabase = await createClient();
  const { error } = await supabase.from("tasks").delete().eq("id", id);
  if (error) return { ok: false, message: error.message };
  revalidatePath("/tasks");
  return { ok: true, message: "Task deleted." };
}
