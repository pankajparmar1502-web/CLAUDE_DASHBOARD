import { NextResponse } from "next/server";
import { db } from "@/lib/db-facade";
import { answerCallback, clearButtons, esc, sendMessage, telegramReady, webhookSecret } from "@/lib/telegram";
import { taskButtons, taskLines, type NotifyTask } from "@/lib/task-notify";
import { istToday, prettyDay } from "@/lib/ist";

export const dynamic = "force-dynamic";

/**
 * What staff send back from Telegram.
 *
 * Telegram calls this on every message and button press. It is a public URL,
 * so the secret header is checked first — without it anyone who found the
 * address could close other people's tasks.
 *
 * Every reply is 200. Telegram retries anything else, and a retried message
 * would be written twice.
 */

type Update = {
  message?: {
    chat: { id: number };
    text?: string;
  };
  callback_query?: {
    id: string;
    data?: string;
    message?: { chat: { id: number }; message_id: number };
  };
};

type Member = {
  name: string; telegram_chat_id: string | null;
  telegram_pending_task: string | null; telegram_pending_note: string | null;
};

const ok = () => NextResponse.json({ ok: true });

async function memberByChat(chatId: string): Promise<Member | null> {
  const { data } = await db().from("team_members")
    .select("name,telegram_chat_id,telegram_pending_task,telegram_pending_note")
    .eq("telegram_chat_id", chatId)
    .maybeSingle<Member>();
  return data ?? null;
}

async function openTasks(member: string) {
  const { data } = await db().from("tasks")
    .select<(NotifyTask & { status: string })[]>("id,title,assigned_to,priority,status,due_date,notes")
    .eq("assigned_to", member).eq("status", "Open")
    .order("due_date")
    .limit(20);
  return data ?? [];
}

/** `/start ABC123` ties this chat to the name that code was made for. */
async function linkChat(chatId: string, code: string): Promise<string | null> {
  const d = db();
  const { data } = await d.from("team_members")
    .select("name").eq("telegram_code", code.toUpperCase().trim())
    .maybeSingle<{ name: string }>();
  if (!data?.name) return null;

  await d.from("team_members")
    .update({ telegram_chat_id: chatId, telegram_code: null })
    .eq("name", data.name);
  return data.name;
}

export async function POST(request: Request) {
  if (!telegramReady()) return ok();

  const secret = webhookSecret();
  if (secret && request.headers.get("x-telegram-bot-api-secret-token") !== secret) {
    console.log("telegram webhook: secret did not match — press Connect bot again");
    return NextResponse.json({ error: "no" }, { status: 401 });
  }
  console.log("telegram webhook: update received");

  let update: Update;
  try { update = (await request.json()) as Update; } catch { return ok(); }

  /* ---------------- button presses ---------------- */
  const cb = update.callback_query;
  if (cb?.data && cb.message) {
    const chatId = String(cb.message.chat.id);
    const member = await memberByChat(chatId);
    if (!member) { await answerCallback(cb.id, "This chat is not linked."); return ok(); }

    const [action, taskId] = cb.data.split(":");
    const d = db();

    // The task is fetched before it is touched: a button lives on in the chat
    // long after the task has moved on, and pressing an old one should say so
    // rather than silently reopen settled work.
    const { data: task } = await d.from("tasks")
      .select("id,title,assigned_to,status").eq("id", taskId)
      .maybeSingle<{ id: string; title: string; assigned_to: string; status: string }>();

    if (!task) { await answerCallback(cb.id, "That task is gone."); return ok(); }
    if (task.assigned_to !== member.name) { await answerCallback(cb.id, "Not your task."); return ok(); }

    if (action === "done") {
      if (task.status !== "Open") { await answerCallback(cb.id, "Already closed."); return ok(); }
      await d.from("tasks").update({ status: "Done", completed_at: new Date().toISOString() }).eq("id", taskId);
      await d.from("task_updates").insert({ task_id: taskId, note: "Closed from Telegram.", via: "telegram" });
      await answerCallback(cb.id, "Closed.");
      await clearButtons(chatId, cb.message.message_id);
      await sendMessage(chatId, `✅ Closed: <b>${esc(task.title)}</b>`);
      return ok();
    }

    if (action === "upd") {
      await d.from("team_members").update({ telegram_pending_task: taskId }).eq("name", member.name);
      await answerCallback(cb.id, "Type the update.");
      await sendMessage(chatId, `✍️ Write the update for <b>${esc(task.title)}</b> — your next message is saved on it.`);
      return ok();
    }

    return ok();
  }

  /* ---------------- plain messages ---------------- */
  const msg = update.message;
  if (!msg?.text) return ok();

  const chatId = String(msg.chat.id);
  const text = msg.text.trim();
  const d = db();

  if (text.startsWith("/start")) {
    const code = text.slice(6).trim();
    if (!code) {
      await sendMessage(chatId, "Open the link from the dashboard, or send <b>/start</b> and your code.");
      return ok();
    }
    const name = await linkChat(chatId, code);
    await sendMessage(chatId, name
      ? `Connected — hello ${esc(name)}.\n\nTasks will come here. Press <b>Done</b> to close one, <b>Update</b> to write what happened. Send /tasks for open tasks, /duty for your responsibilities, /note to write today\u2019s note.`
      : "That code is not right. Ask for a fresh one from the dashboard.");
    return ok();
  }

  const member = await memberByChat(chatId);
  if (!member) {
    await sendMessage(chatId, "This chat is not linked yet. Open the link from the dashboard to connect.");
    return ok();
  }

  if (text === "/note") {
    await d.from("team_members").update({ telegram_pending_note: istToday() }).eq("name", member.name);
    await sendMessage(chatId, "Likhiye — aaj ka note aapke naam se save ho jayega.");
    return ok();
  }

  if (text === "/duty") {
    const { data: duties } = await d.from("team_responsibilities")
      .select<{ title: string; frequency: string }[]>("title,frequency")
      .eq("member", member.name).order("sort_order");
    await sendMessage(chatId, duties?.length
      ? [`<b>Aapki responsibility</b>`,
         ...duties.map((r, i) => `${i + 1}. ${esc(r.title)} <i>(${esc(r.frequency)})</i>`)].join("\n")
      : "Abhi koi responsibility likhi nahi gayi hai.");
    return ok();
  }

  if (text === "/tasks" || text === "/start@") {
    const list = await openTasks(member.name);
    if (!list.length) { await sendMessage(chatId, "Nothing open. 🎉"); return ok(); }
    await sendMessage(chatId, `<b>${list.length} open</b>`);
    for (const t of list) await sendMessage(chatId, taskLines(t), taskButtons(t.id));
    return ok();
  }

  // Anything else is an update, if one was asked for.
  if (member.telegram_pending_task) {
    const taskId = member.telegram_pending_task;
    await d.from("task_updates").insert({ task_id: taskId, note: text, via: "telegram" });
    await d.from("team_members").update({ telegram_pending_task: null }).eq("name", member.name);

    const { data: t } = await d.from("tasks").select("title").eq("id", taskId)
      .maybeSingle<{ title: string }>();
    await sendMessage(chatId, `Saved on <b>${esc(t?.title ?? "the task")}</b>.`);
    return ok();
  }

  // An evening note. Asked for once a day; anything written that evening is
  // kept, not only the first message.
  if (member.telegram_pending_note) {
    await d.from("daily_notes").insert({
      member: member.name, work_date: member.telegram_pending_note,
      note: text, via: "telegram",
    });
    await sendMessage(chatId, "Note likh liya. Shukriya 🙏");
    return ok();
  }

  await sendMessage(chatId, "Send /tasks to see what is open, or press <b>Update</b> on a task first.");
  return ok();
}

/** A quick look at whether Telegram is wired up, for the Settings card. */
export async function GET() {
  const { data } = await db().from("team_members")
    .select<{ name: string; telegram_chat_id: string | null }[]>("name,telegram_chat_id")
    .order("name");
  return NextResponse.json({
    ready: telegramReady(),
    linked: (data ?? []).filter((m) => m.telegram_chat_id).map((m) => m.name),
    today: prettyDay(new Date().toISOString().slice(0, 10)),
  });
}
