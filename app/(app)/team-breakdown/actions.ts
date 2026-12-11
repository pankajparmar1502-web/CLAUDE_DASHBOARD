"use server";
import { revalidatePath } from "next/cache";
import { requireStaff } from "@/lib/auth";
import { db } from "@/lib/db-facade";

export type Result = { ok: boolean; message: string };

export async function saveResponsibility(input: {
  id?: string; member: string; title: string; description: string; minutes: string; frequency: string;
}): Promise<Result> {
  await requireStaff();

  const member = input.member.trim();
  const title = input.title.trim();
  if (!member) return { ok: false, message: "Which person?" };
  if (!title) return { ok: false, message: "Give the responsibility a name." };

  const raw = input.minutes.trim();
  const minutes = raw === "" ? null : Number(raw);
  if (minutes !== null && (!Number.isFinite(minutes) || minutes < 0 || minutes > 10080)) {
    return { ok: false, message: "Time should be minutes for one round — a number from 0 up to a week's worth." };
  }

  const row = {
    member, title,
    description: input.description.trim() || null,
    minutes: minutes === null ? null : Math.round(minutes),
    frequency: input.frequency,
    updated_at: new Date().toISOString(),
  };

  const d = db();
  const { error } = input.id
    ? await d.from("team_responsibilities").update(row).eq("id", input.id)
    : await d.from("team_responsibilities").insert(row);
  if (error) return { ok: false, message: error.message };

  revalidatePath("/team-breakdown");
  return { ok: true, message: input.id ? "Saved." : "Added." };
}

export async function deleteResponsibility(id: string): Promise<Result> {
  await requireStaff();
  const { error } = await db().from("team_responsibilities").delete().eq("id", id);
  if (error) return { ok: false, message: error.message };
  revalidatePath("/team-breakdown");
  return { ok: true, message: "Removed." };
}
