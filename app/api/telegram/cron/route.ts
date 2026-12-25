import { NextResponse } from "next/server";
import { db } from "@/lib/db-facade";
import { istToday, prettyDay } from "@/lib/ist";
import { esc, sendMessage, telegramReady } from "@/lib/telegram";
import { taskButtons, taskLines, type NotifyTask } from "@/lib/task-notify";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

type Row = NotifyTask & { status: string; reminded_on: string | null };
type Duty = { member: string; title: string; frequency: string };

/**
 * Which standing work is worth naming today.
 *
 * Daily work every day; weekly work on Monday; monthly on the first. Naming
 * all of it every morning is how a list stops being read.
 */
function dueToday(frequency: string, day: Date): boolean {
  if (frequency === "Daily") return true;
  if (frequency === "Weekly") return day.getUTCDay() === 1;
  if (frequency === "Monthly") return day.getUTCDate() === 1;
  return false;
}

/**
 * The morning round: everyone with open work hears about it once.
 *
 * Vercel runs this on a timer, and the timer is public, so it carries the
 * cron secret. A task is marked with the day it was mentioned so a second
 * run — a retry, a manual press — does not repeat itself.
 */
export async function GET(request: Request) {
  const slot = new URL(request.url).searchParams.get("slot") ?? "morning";
  const secret = process.env.CRON_SECRET ?? "";
  if (!secret) {
    console.log("telegram cron: CRON_SECRET is not set — refusing to run");
    return NextResponse.json(
      { error: "CRON_SECRET is not set in Vercel, so this cannot be trusted." },
      { status: 503 },
    );
  }
  if ((request.headers.get("authorization") ?? "") !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "no" }, { status: 401 });
  }
  if (!telegramReady()) return NextResponse.json({ skipped: "no bot token" });

  const today = istToday();
  const d = db();

  if (slot === "evening") return evening(d, today);

  const { data: tasks } = await d.from("tasks")
    .select<Row[]>("id,title,assigned_to,priority,status,due_date,notes,reminded_on")
    .eq("status", "Open").order("due_date");

  const { data: members } = await d.from("team_members")
    .select<{ name: string; telegram_chat_id: string | null }[]>("name,telegram_chat_id");

  const { data: duties } = await d.from("team_responsibilities")
    .select<Duty[]>("member,title,frequency").order("member").order("sort_order");

  const chats = new Map((members ?? [])
    .filter((m) => m.telegram_chat_id)
    .map((m) => [m.name, m.telegram_chat_id as string]));

  // Only what is due today or already past. Work with a date further out is
  // not news yet, and a daily nudge about it is how people learn to ignore
  // the bot.
  const live = (tasks ?? []).filter((t) =>
    t.due_date && t.due_date <= today && t.reminded_on !== today);

  const day = new Date(`${today}T00:00:00Z`);

  let sent = 0;
  for (const [member, chat] of chats) {
    // The standing work first: it is what the day is actually made of, and
    // the special tasks sit on top of it.
    const standing = (duties ?? []).filter((r) =>
      r.member === member && dueToday(r.frequency, day));
    if (standing.length) {
      await sendMessage(chat, [
        `<b>Aaj ki responsibility</b>`,
        ...standing.map((r, i) => `${i + 1}. ${esc(r.title)}`),
      ].join("\n"));
    }

    const mine = live.filter((t) => t.assigned_to === member);
    if (!mine.length) continue;

    const late = mine.filter((t) => (t.due_date ?? "") < today).length;
    await sendMessage(chat, late
      ? `<b>${mine.length} to do today</b> — ${late} overdue`
      : `<b>${mine.length} due today</b>`);

    for (const t of mine) await sendMessage(chat, taskLines(t), taskButtons(t.id));
    sent += mine.length;
  }

  if (live.length) {
    await d.from("tasks").update({ reminded_on: today })
      .in("id", live.filter((t) => chats.has(t.assigned_to)).map((t) => t.id));
  }

  // The owner gets the overview, whoever it was sent to.
  // Whoever is named here gets the overview. Their own linked chat is used,
  // so there is no id to find and paste into the environment.
  const owner = chats.get("Pankaj") ?? process.env.TELEGRAM_OWNER_CHAT_ID;
  if (owner) {
    const open = (tasks ?? []).length;
    const overdue = (tasks ?? []).filter((t) => t.due_date && t.due_date < today).length;
    const unlinked = (tasks ?? [])
      .filter((t) => !chats.has(t.assigned_to))
      .map((t) => t.assigned_to);
    await sendMessage(owner, [
      `<b>${prettyDay(today)}</b>`,
      `${open} open · ${overdue} overdue · ${sent} reminders sent`,
      unlinked.length ? `Not on Telegram: ${esc([...new Set(unlinked)].join(", "))}` : null,
    ].filter(Boolean).join("\n"));
  }

  return NextResponse.json({ sent, considered: live.length });
}

/**
 * The evening round: everyone is asked how the day went, and whatever they
 * write next is kept against today.
 */
async function evening(d: ReturnType<typeof db>, today: string) {
  const { data: members } = await d.from("team_members")
    .select<{ name: string; telegram_chat_id: string | null }[]>("name,telegram_chat_id");

  const linked = (members ?? []).filter((m) => m.telegram_chat_id);
  let asked = 0;
  for (const m of linked) {
    await d.from("team_members").update({ telegram_pending_note: today }).eq("name", m.name);
    await sendMessage(m.telegram_chat_id as string,
      "<b>Aaj ka note</b>\n\nAaj kya kaam hua, kya reh gaya, koi dikkat aayi? Seedha yahin likh dijiye.");
    asked += 1;
  }
  return NextResponse.json({ asked });
}
