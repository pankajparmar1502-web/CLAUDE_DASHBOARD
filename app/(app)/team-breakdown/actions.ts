"use server";
import { revalidatePath } from "next/cache";
import { requireStaff } from "@/lib/auth";
import { db } from "@/lib/db-facade";
import { announceTask } from "@/lib/task-notify";
import { linkCode, sendMessage, telegramReady } from "@/lib/telegram";
import { byOwner, needsNumber, readOpenTickets, ticketButtons, ticketLines } from "@/lib/ticket-notify";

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

/* ------------------------------------------------------------------ *
 * Special tasks
 *
 * A responsibility is the work that comes round; a task is the one-off
 * thing asked of someone today. It stays open until it is closed, and
 * what happened in between is written on the task itself rather than
 * said once in passing and lost.
 * ------------------------------------------------------------------ */

export async function saveTask(input: {
  id?: string; member: string; title: string; detail: string;
  priority: string; due: string;
}): Promise<Result> {
  await requireStaff();

  const member = input.member.trim();
  const title = input.title.trim();
  if (!member) return { ok: false, message: "Who is this task for?" };
  if (!title) return { ok: false, message: "Give the task a name." };

  const row = {
    assigned_to: member,
    title,
    notes: input.detail.trim(),
    priority: input.priority,
    due_date: input.due.trim() || null,
  };

  const d = db();
  const { data, error } = input.id
    ? await d.from("tasks").update(row).eq("id", input.id).select("id").maybeSingle<{ id: string }>()
    : await d.from("tasks").insert({ ...row, status: "Open" }).select("id").maybeSingle<{ id: string }>();
  if (error) return { ok: false, message: error.message };

  // Telling the person is part of assigning, but it must never be the reason
  // a save appears to fail.
  const id = data?.id ?? input.id;
  if (id) {
    await announceTask(
      { id, title, assigned_to: member, priority: row.priority, due_date: row.due_date, notes: row.notes },
      input.id ? "✏️ <b>Task changed</b>" : "📋 <b>New task</b>",
    );
  }

  revalidatePath("/team-breakdown");
  return { ok: true, message: input.id ? "Task saved." : "Task assigned." };
}

/** An update is added, never overwritten: the thread is the task's history. */
export async function addTaskUpdate(taskId: string, note: string): Promise<Result> {
  await requireStaff();
  const text = note.trim();
  if (!text) return { ok: false, message: "Write the update first." };

  const { error } = await db().from("task_updates").insert({ task_id: taskId, note: text });
  if (error) return { ok: false, message: error.message };

  revalidatePath("/team-breakdown");
  return { ok: true, message: "Update added." };
}

/**
 * Closing keeps the task and its updates; it only moves out of the open
 * list. Deleting is separate and deliberate, because the thread is often
 * the only record of why something was done.
 */
export async function setTaskStatus(taskId: string, open: boolean): Promise<Result> {
  await requireStaff();
  const { error } = await db().from("tasks").update({
    status: open ? "Open" : "Done",
    completed_at: open ? null : new Date().toISOString(),
  }).eq("id", taskId);
  if (error) return { ok: false, message: error.message };

  revalidatePath("/team-breakdown");
  return { ok: true, message: open ? "Reopened." : "Closed." };
}

export async function deleteTask(taskId: string): Promise<Result> {
  await requireStaff();
  const { error } = await db().from("tasks").delete().eq("id", taskId);
  if (error) return { ok: false, message: error.message };
  revalidatePath("/team-breakdown");
  return { ok: true, message: "Task deleted." };
}

/**
 * A fresh code for someone to connect their Telegram.
 *
 * Replacing the code each time is deliberate: a code that has been read out
 * in a room should stop working once a new one is asked for.
 */
export async function makeTelegramCode(member: string): Promise<Result & { code?: string }> {
  await requireStaff();
  const code = linkCode();
  const { error } = await db().from("team_members")
    .update({ telegram_code: code, telegram_chat_id: null, telegram_pending_task: null })
    .eq("name", member);
  if (error) return { ok: false, message: error.message };
  revalidatePath("/settings");
  return { ok: true, message: "Code ready.", code };
}

export async function unlinkTelegram(member: string): Promise<Result> {
  await requireStaff();
  const { error } = await db().from("team_members")
    .update({ telegram_chat_id: null, telegram_code: null, telegram_pending_task: null })
    .eq("name", member);
  if (error) return { ok: false, message: error.message };
  revalidatePath("/settings");
  return { ok: true, message: "Disconnected." };
}

/**
 * Push every open ticket that has no number to whoever owns it, now.
 *
 * The morning round does this a few at a time, so a backlog clears slowly.
 * This is the button for when someone wants it cleared today.
 */
export async function pushOpenTickets(): Promise<Result> {
  await requireStaff();
  if (!telegramReady()) return { ok: false, message: "Telegram is not set up yet." };

  const tickets = (await readOpenTickets()).filter(needsNumber);
  if (!tickets.length) return { ok: true, message: "Every open ticket already has a number." };

  const d = db();
  const { data: members } = await d.from("team_members")
    .select<{ name: string; telegram_chat_id: string | null }[]>("name,telegram_chat_id");
  const chats = new Map((members ?? [])
    .filter((m) => m.telegram_chat_id)
    .map((m) => [m.name, m.telegram_chat_id as string]));

  let sent = 0;
  const notLinked = new Set<string>();
  for (const [owner, list] of byOwner(tickets)) {
    const chat = chats.get(owner);
    if (!chat) { notLinked.add(owner); continue; }

    await sendMessage(chat, `<b>${list.length} ticket${list.length === 1 ? "" : "s"}</b> waiting for a ticket number`);
    // Ten at a time. A longer wall is one nobody answers.
    const batch = list.slice(0, 10);
    for (const t of batch) await sendMessage(chat, ticketLines(t), ticketButtons(t));
    await d.from("support_tickets").update({ nudged_on: new Date().toISOString().slice(0, 10) })
      .in("id", batch.map((t) => t.id));
    sent += batch.length;
  }

  revalidatePath("/team-breakdown");
  const missing = [...notLinked];
  return {
    ok: true,
    message: `Sent ${sent} on Telegram.${missing.length ? ` ${missing.join(", ")} not linked yet.` : ""}`,
  };
}
