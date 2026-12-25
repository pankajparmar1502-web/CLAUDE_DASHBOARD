/**
 * How a task reads on a phone, and getting it there.
 *
 * Kept apart from both the screen and the webhook, because the same wording
 * is sent when a task is assigned, when it is due, and when someone asks the
 * bot what they are carrying.
 */
import { prettyDay } from "./ist";
import { db } from "./db-facade";
import { esc, sendMessage, telegramReady } from "./telegram";

export type NotifyTask = {
  id: string; title: string; assigned_to: string;
  priority: string; due_date: string | null; notes: string;
};

/** The chat id for a staff member, or null if they have not linked yet. */
export async function chatIdFor(member: string): Promise<string | null> {
  const { data } = await db().from("team_members")
    .select("telegram_chat_id").eq("name", member)
    .maybeSingle<{ telegram_chat_id: string | null }>();
  return data?.telegram_chat_id ?? null;
}

export function taskLines(t: NotifyTask): string {
  const bits = [
    t.due_date ? `Due: ${prettyDay(t.due_date)}` : null,
    t.priority !== "Normal" ? t.priority : null,
  ].filter(Boolean);

  return [
    `<b>${esc(t.title)}</b>`,
    bits.length ? esc(bits.join(" · ")) : null,
    t.notes ? `\n${esc(t.notes)}` : null,
  ].filter(Boolean).join("\n");
}

const BUTTONS = (id: string) => [[
  { text: "✅ Done", callback_data: `done:${id}` },
  { text: "✍️ Update", callback_data: `upd:${id}` },
]];

/**
 * Announce a task to the person it is for.
 *
 * Returns quietly when Telegram is not set up or the person has not linked
 * their chat — neither is an error worth stopping a save for.
 */
export async function announceTask(t: NotifyTask, heading: string): Promise<void> {
  if (!telegramReady()) return;
  const chat = await chatIdFor(t.assigned_to);
  if (!chat) return;
  await sendMessage(chat, `${heading}\n\n${taskLines(t)}`, BUTTONS(t.id));
}

export const taskButtons = BUTTONS;
