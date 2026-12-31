import { NextResponse } from "next/server";
import { db } from "@/lib/db-facade";
import { istToday, prettyDay } from "@/lib/ist";
import { SHARED, SHARED_LABEL } from "@/lib/team";
import { esc, sendLocationButton, sendMessage, telegramReady } from "@/lib/telegram";
import { taskButtons, taskLines, type NotifyTask } from "@/lib/task-notify";
import { byOwner, needsNumber, readOpenTickets, ticketButtons, ticketLines } from "@/lib/ticket-notify";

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
function dueThisWeek(frequency: string, day: Date): boolean {
  if (frequency === "Daily" || frequency === "Weekly") return true;
  if (frequency !== "Monthly") return false;
  // A month turns over somewhere inside the coming week, so the monthly work
  // is named now: Monday is the only day this list is sent, and waiting for
  // the 1st would mean it is never named at all.
  for (let i = 0; i < 7; i += 1) {
    const ahead = new Date(day);
    ahead.setUTCDate(day.getUTCDate() + i);
    if (ahead.getUTCDate() === 1) return true;
  }
  return false;
}

const isMonday = (day: Date) => day.getUTCDay() === 1;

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

  // Tickets that were written down but never carried a number back. Those are
  // the ones nobody can chase.
  const openTickets = await readOpenTickets();
  const ticketsFor = byOwner(openTickets);

  const chats = new Map((members ?? [])
    .filter((m) => m.telegram_chat_id)
    .map((m) => [m.name, m.telegram_chat_id as string]));

  // Only what is due today or already past. Work with a date further out is
  // not news yet, and a daily nudge about it is how people learn to ignore
  // the bot.
  const live = (tasks ?? []).filter((t) =>
    t.due_date && t.due_date <= today && t.reminded_on !== today);

  // Who has already punched in, so the button is not pushed at someone who
  // is standing in the shop and has done it.
  const { data: punched } = await d.from("staff_attendance")
    .select<{ staff_name: string; in_at: string | null }[]>("staff_name,in_at")
    .eq("work_date", today);
  const alreadyIn = new Set((punched ?? []).filter((r) => r.in_at).map((r) => r.staff_name));

  let sent = 0;
  for (const [member, chat] of chats) {
    if (!alreadyIn.has(member)) {
      await sendLocationButton(chat,
        "<b>Good morning</b>\n\nPress the button below once you reach the shop.",
        "📍 Punch");
    }

    // Tickets, before the tasks: a ticket with no number is work that has
    // stalled, and it only takes one reply to unstick it.
    const tickets = (ticketsFor.get(member) ?? []).filter(needsNumber);
    const fresh = tickets.filter((t) => t.nudged_on !== today);
    if (fresh.length) {
      await sendMessage(chat,
        `<b>${tickets.length} ticket${tickets.length === 1 ? "" : "s"}</b> with no ticket number yet`);
      // A few a day, oldest first. Thirty at once is a wall nobody answers.
      const batch = fresh.slice(0, 5);
      for (const t of batch) await sendMessage(chat, ticketLines(t), ticketButtons(t));
      await d.from("support_tickets").update({ nudged_on: today })
        .in("id", batch.map((t) => t.id));
      sent += batch.length;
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
    const present = alreadyIn.size;
    const missing = [...chats.keys()].filter((n) => !alreadyIn.has(n));
    await sendMessage(owner, [
      `<b>${prettyDay(today)}</b>`,
      `${open} open · ${overdue} overdue · ${sent} reminders sent`,
      `Punched in: ${present}${missing.length ? ` · still to punch: ${esc(missing.join(", "))}` : ""}`,
      `Tickets: ${openTickets.length} open · ${openTickets.filter(needsNumber).length} with no number`,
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

  const { data: punched } = await d.from("staff_attendance")
    .select<{ staff_name: string; in_at: string | null; out_at: string | null }[]>("staff_name,in_at,out_at")
    .eq("work_date", today);
  const owing = new Set((punched ?? []).filter((r) => r.in_at && !r.out_at).map((r) => r.staff_name));

  /*
   * Responsibilities once a week, not every morning.
   *
   * The same list read out daily stops being read. Sent on Monday with the
   * note, it is read once and covers the week, and the morning message is
   * left for what has actually changed.
   */
  const day = new Date(`${today}T00:00:00Z`);
  const { data: duties } = isMonday(day)
    ? await d.from("team_responsibilities")
      .select<Duty[]>("member,title,frequency").order("member").order("sort_order")
    : { data: [] as Duty[] };

  const linked = (members ?? []).filter((m) => m.telegram_chat_id);
  let asked = 0;
  for (const m of linked) {
    const standing = (duties ?? []).filter((r) =>
      r.member === m.name && dueThisWeek(r.frequency, day));
    // Shared work goes to everyone, under its own heading — it is not theirs
    // alone, and reading it as if it were makes the list feel longer than it is.
    const shared = (duties ?? []).filter((r) =>
      r.member === SHARED && dueThisWeek(r.frequency, day));

    if (standing.length || shared.length) {
      await sendMessage(m.telegram_chat_id as string, [
        standing.length ? "<b>This week\u2019s responsibilities</b>" : null,
        ...standing.map((r, i) => `${i + 1}. ${esc(r.title)}`),
        shared.length ? `${standing.length ? "\n" : ""}<b>${SHARED_LABEL}</b>` : null,
        ...shared.map((r) => `• ${esc(r.title)}`),
      ].filter(Boolean).join("\n"));
    }

    if (owing.has(m.name)) {
      await sendLocationButton(m.telegram_chat_id as string,
        "Punch out before you leave.", "📍 Punch");
    }
    await d.from("team_members").update({ telegram_pending_note: today }).eq("name", m.name);
    await sendMessage(m.telegram_chat_id as string,
      "<b>Today\u2019s note</b>\n\nWhat got done, what is left, anything that went wrong? Write it here.");
    asked += 1;
  }
  return NextResponse.json({ asked });
}
