import { NextResponse } from "next/server";
import { db } from "@/lib/db-facade";
import {
  answerCallback, clearButtons, esc, sendLocationButton, sendMessage,
  telegramReady, webhookSecret,
} from "@/lib/telegram";
import { SHOP, distanceM } from "@/lib/attendance";
import { SHARED, SHARED_LABEL } from "@/lib/team";
import { clearDraft, expenseButton, expenseText, startExpense, startTransfer } from "@/lib/expense-bot";
import { byOwner, needsNumber, readOpenTickets, ticketButtons, ticketLines } from "@/lib/ticket-notify";
import { flaggedButtons, flaggedLines, unreportedFlagged } from "@/lib/risk-notify";
import { riskIssue } from "@/app/(app)/dashboard/risk-issue";
import { taskButtons, taskLines, type NotifyTask } from "@/lib/task-notify";
import {
  courierButtons, courierMissing, kindButtons, marketButtons,
  parcelsLeftBehind, partnerButtons, partnerLeftBehind,
} from "@/lib/handoff-bot";
import { receive, setCondition, openReturn, modeButtons, resolveQueued, skipQueued } from "@/lib/return-bot";
import { cancelScan, undoCancel } from "@/lib/cancel-bot";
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
    location?: { latitude: number; longitude: number };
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
  telegram_pending_ticket: string | null; telegram_pending_ticket_mode: string | null;
  telegram_pending_return: string | null; telegram_pending_handoff: string | null;
  telegram_pending_scan: string | null;
};

const ok = () => NextResponse.json({ ok: true });

async function memberByChat(chatId: string): Promise<Member | null> {
  const { data } = await db().from("team_members")
    .select("name,telegram_chat_id,telegram_pending_task,telegram_pending_note,telegram_pending_ticket,telegram_pending_ticket_mode,telegram_pending_return,telegram_pending_handoff,telegram_pending_scan")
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

/** IST clock time, for reading back a punch. */
const clock = (iso: string) =>
  new Date(iso).toLocaleTimeString("en-IN", {
    timeZone: "Asia/Kolkata", hour: "numeric", minute: "2-digit", hour12: true,
  });

/**
 * One tap punches whichever way is left today: in if there is no in yet, out
 * if there is. Asking which one they meant is a question the register can
 * already answer.
 */
async function punch(
  d: ReturnType<typeof db>, member: string, chatId: string,
  lat: number, lng: number,
): Promise<void> {
  const dist = distanceM(lat, lng, SHOP.lat, SHOP.lng);
  if (dist > SHOP.radiusM) {
    await sendMessage(chatId,
      `You are about <b>${dist} m</b> from the shop. Punch once you have arrived.`);
    return;
  }

  const day = istToday();
  const now = new Date().toISOString();
  const { data: row } = await d.from("staff_attendance")
    .select<{ id: string; in_at: string | null; out_at: string | null }>("id,in_at,out_at")
    .eq("staff_name", member).eq("work_date", day).maybeSingle();

  if (!row?.in_at) {
    if (row) {
      await d.from("staff_attendance")
        .update({ in_at: now, in_distance_m: dist, status: "Present" }).eq("id", row.id);
    } else {
      await d.from("staff_attendance").insert({
        staff_name: member, work_date: day,
        in_at: now, in_distance_m: dist, status: "Present",
      });
    }
    await sendMessage(chatId, `✅ <b>Punch in — ${clock(now)}</b>\n${dist} m from the shop. Have a good day.`);
    return;
  }

  if (row.out_at) {
    await sendMessage(chatId,
      `Today is already punched.\nIn ${clock(row.in_at)} · Out ${clock(row.out_at)}`);
    return;
  }

  await d.from("staff_attendance").update({ out_at: now, out_distance_m: dist }).eq("id", row.id);
  const mins = Math.round((Date.parse(now) - Date.parse(row.in_at)) / 60000);
  const worked = mins < 60 ? `${mins} m` : `${Math.floor(mins / 60)} h ${mins % 60} m`;
  await sendMessage(chatId, `👋 <b>Punch out — ${clock(now)}</b>\n${worked} worked today. Thank you.`);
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

    const [action, rowId] = cb.data.split(":");
    const d = db();

    // cb.data, not action: action holds only the part before the first colon,
    // and these carry two.
    if (cb.data.startsWith("xc:")) {
      const id = cb.data.split(":")[1];
      if (id) await undoCancel(id, chatId);
      return ok();
    }

    if (cb.data.startsWith("hk:")) {
      const kind = cb.data.slice(3);
      if (kind === "none") {
        await answerCallback(cb.id, "Which courier?");
        await sendMessage(chatId, "Which courier boy did not come?", courierButtons());
      } else if (kind === "lbhpick") {
        await answerCallback(cb.id, "Which marketplace?");
        await sendMessage(chatId,
          "Was a whole courier\u2019s load left behind, or only some parcels?", marketButtons());
      } else {
        await d.from("team_members")
          .update({ telegram_pending_handoff: "LBH" }).eq("name", member.name);
        await answerCallback(cb.id, "Send the order numbers.");
        await sendMessage(chatId,
          "📦 Send the order numbers of the parcels left behind \u2014 "
          + "one message, separated by spaces or commas.");
      }
      return ok();
    }

    if (cb.data.startsWith("hm:")) {
      await answerCallback(cb.id, "Which courier?");
      await sendMessage(chatId, "Which courier partner did not pick up?",
        partnerButtons(cb.data.slice(3)));
      return ok();
    }

    if (cb.data.startsWith("hp:")) {
      await answerCallback(cb.id, "Sending.");
      await partnerLeftBehind(cb.data.slice(3), member.name, chatId);
      return ok();
    }

    if (cb.data.startsWith("hn:")) {
      await answerCallback(cb.id, "Sending.");
      await courierMissing(cb.data.slice(3), member.name, chatId);
      return ok();
    }

    if (cb.data.startsWith("rm:")) {
      const mode = cb.data.split(":")[1] ?? "ASK";
      await d.from("team_members").update({ telegram_pending_return: mode }).eq("name", member.name);
      await answerCallback(cb.id, "Scanning on");
      await sendMessage(chatId,
        `<b>Scanning on</b> \u2014 ${mode === "RTO" ? "RTO pile" : mode === "CUSTOMER_RETURN" ? "customer returns" : "mixed"}.\n\n` +
        "Scan one parcel after another. Send /stop when the pile is done.");
      return ok();
    }

    if (cb.data.startsWith("rn:")) {
      const [, type, orderId] = cb.data.split(":");
      if (type && orderId) {
        await openReturn(orderId, type, member.name, String(cb.message?.chat.id ?? ""));
      }
      return ok();
    }

    if (cb.data.startsWith("rc:")) {
      const [, key, id] = cb.data.split(":");
      if (key && id) await setCondition(id, key, String(cb.message?.chat.id ?? ""));
      return ok();
    }

    if (action.startsWith("x")) {
      const toast = await expenseButton(member.name, chatId, cb.data);
      await answerCallback(cb.id, toast || "Done");
      return ok();
    }

    if (action === "rrisk") {
      await d.from("team_members").update({
        telegram_pending_ticket: rowId, telegram_pending_ticket_mode: "risk",
      }).eq("name", member.name);
      await answerCallback(cb.id, "Send the ticket number.");
      await sendMessage(chatId, "🎫 Send the ticket number the marketplace gave you.");
      return ok();
    }

    if (action === "tid" || action === "tnote" || action === "tclose") {
      const { data: t } = await d.from("support_tickets")
        .select<{ id: string; issue: string | null; status: string }>("id,issue,status")
        .eq("id", rowId).maybeSingle();
      if (!t) { await answerCallback(cb.id, "That ticket is gone."); return ok(); }

      if (action === "tclose") {
        await d.from("support_tickets")
          .update({ status: "CLOSED", updated_at: new Date().toISOString() }).eq("id", rowId);
        await answerCallback(cb.id, "Closed.");
        await clearButtons(chatId, cb.message.message_id);
        await sendMessage(chatId, `✅ Closed: <b>${esc(t.issue ?? "ticket")}</b>`);
        return ok();
      }

      await d.from("team_members").update({
        telegram_pending_ticket: rowId,
        telegram_pending_ticket_mode: action === "tid" ? "id" : "note",
      }).eq("name", member.name);
      await answerCallback(cb.id, action === "tid" ? "Send the number." : "Write the note.");
      await sendMessage(chatId, action === "tid"
        ? `🎫 <b>${esc(t.issue ?? "Ticket")}</b>\n\nSend the ticket number the marketplace gave you.`
        : `📝 <b>${esc(t.issue ?? "Ticket")}</b>\n\nWrite what happened.`);
      return ok();
    }

    const taskId = rowId;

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
  if (!msg) return ok();

  // A location is only ever sent by pressing the punch button.
  if (msg.location) {
    const chat = String(msg.chat.id);
    const who = await memberByChat(chat);
    if (!who) {
      await sendMessage(chat, "This chat is not linked yet.");
      return ok();
    }
    await punch(db(), who.name, chat, msg.location.latitude, msg.location.longitude);
    return ok();
  }

  if (!msg.text) return ok();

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
      ? `Connected — hello ${esc(name)}.\n\nTasks will come here. Press <b>Done</b> to close one, <b>Update</b> to write what happened. Send /punch to punch in or out, /expense for a spend, /transfer for money between firms, /duty for responsibilities, /tasks for tasks, /tickets for open tickets, /note for today\u2019s note.`
      : "That code is not right — it was probably replaced by a newer one. Ask for the current link and tap it again.");
    return ok();
  }

  const member = await memberByChat(chatId);
  if (!member) {
    await sendMessage(chatId, "This chat is not linked yet. Open the link from the dashboard to connect.");
    return ok();
  }

  /**
   * What a slash message was meant to be.
   *
   * People type the plural, misspell it, or let the keyboard capitalise it,
   * and Telegram adds @botname in groups. Anything unrecognised still counts
   * as a command: a stray /word must never be filed as a note, which is
   * exactly what used to happen all evening once the note prompt had gone out.
   */
  const command = text.startsWith("/")
    ? (() => {
        const word = text.split(/\s/)[0].slice(1).split("@")[0].toLowerCase()
          .replace(/[^a-z]/g, "");
        const of: Record<string, string> = {
          expense: "expense", expenses: "expense", expence: "expense",
          expences: "expense", expencises: "expense", expens: "expense",
          spend: "expense", kharch: "expense",
          cancelled: "cancelled", canceled: "cancelled", cancelorder: "cancelled",
          cancelorders: "cancelled", pulled: "cancelled",
          return: "return", returns: "return", rto: "return",
          scan: "return", wapas: "return", parcel: "return",
          transfer: "transfer", transfers: "transfer",
          punch: "punch", punchin: "punch", punchout: "punch", attendance: "punch",
          note: "note", notes: "note",
          task: "tasks", tasks: "tasks",
          ticket: "tickets", tickets: "tickets",
          duty: "duty", duties: "duty", responsibility: "duty",
          flagged: "flagged", risk: "flagged",
          courier: "courier", couriour: "courier", couroir: "courier",
          pickup: "courier", lbh: "courier", handover: "courier",
          stop: "cancel", cancel: "cancel", band: "cancel", khatam: "cancel",
          skip: "skip", chodo: "skip",
          start: "start", help: "help",
        };
        return of[word] ?? "unknown";
      })()
    : null;

  if (command === "punch") {
    await sendLocationButton(chatId,
      "Press the button below to punch — Telegram will send your location.",
      "📍 Punch");
    return ok();
  }

  if (command === "expense") {
    await startExpense(member.name, chatId);
    return ok();
  }

  if (command === "transfer") {
    await startTransfer(member.name, chatId);
    return ok();
  }

  if (command === "return") {
    await sendMessage(chatId,
      "<b>Which pile are you doing?</b>\n\nPick once, then just scan \u2014 every parcel is taken in as intact. " +
      "Tap the button under a parcel only when that one is damaged.",
      modeButtons());
    return ok();
  }

  if (command === "cancelled") {
    await d.from("team_members").update({ telegram_pending_return: "CANCEL" }).eq("name", member.name);
    await sendMessage(chatId,
      "<b>Cancellation scanning on.</b>\n\nScan the label of every order you are pulling. " +
      "Each one is marked cancelled straight away \u2014 tap Undo under a line if a label went through by mistake." +
      "\n\nSend /stop when the pile is done.");
    return ok();
  }

  if (command === "cancel") {
    await clearDraft(member.name);
    await d.from("team_members").update({
      telegram_pending_task: null, telegram_pending_note: null,
      telegram_pending_ticket: null, telegram_pending_ticket_mode: null,
      telegram_pending_return: null, telegram_pending_handoff: null,
      telegram_pending_scan: null,
    }).eq("name", member.name);
    await sendMessage(chatId, "Stopped. Scanning is off and nothing half-finished was saved.");
    return ok();
  }

  if (command === "flagged") {
    const list = await unreportedFlagged();
    if (!list.length) { await sendMessage(chatId, "No flagged orders waiting. 🎉"); return ok(); }
    await sendMessage(chatId, `<b>${list.length} flagged order${list.length === 1 ? "" : "s"}</b> not reported yet`);
    for (const o of list.slice(0, 10)) await sendMessage(chatId, flaggedLines(o), flaggedButtons(o));
    return ok();
  }

  if (command === "tickets") {
    const mine = byOwner(await readOpenTickets()).get(member.name) ?? [];
    if (!mine.length) { await sendMessage(chatId, "No open tickets. 🎉"); return ok(); }
    const pending = mine.filter(needsNumber);
    await sendMessage(chatId,
      `<b>${mine.length} open ticket</b>${pending.length ? ` · ${pending.length} with no number yet` : ""}`);
    for (const t of (pending.length ? pending : mine).slice(0, 10)) {
      await sendMessage(chatId, ticketLines(t), ticketButtons(t));
    }
    return ok();
  }

  if (command === "note") {
    await d.from("team_members").update({ telegram_pending_note: istToday() }).eq("name", member.name);
    await sendMessage(chatId, "Go ahead — today\u2019s note will be saved under your name.");
    return ok();
  }

  if (command === "duty") {
    const { data: duties } = await d.from("team_responsibilities")
      .select<{ member: string; title: string; frequency: string }[]>("member,title,frequency")
      .in("member", [member.name, SHARED]).order("sort_order");
    const mineDuties = (duties ?? []).filter((r) => r.member !== SHARED);
    const sharedDuties = (duties ?? []).filter((r) => r.member === SHARED);
    await sendMessage(chatId, duties?.length
      ? [
          mineDuties.length ? `<b>Your responsibilities</b>` : null,
          ...mineDuties.map((r, i) => `${i + 1}. ${esc(r.title)} <i>(${esc(r.frequency)})</i>`),
          sharedDuties.length ? `${mineDuties.length ? "\n" : ""}<b>${SHARED_LABEL}</b>` : null,
          ...sharedDuties.map((r) => `• ${esc(r.title)} <i>(${esc(r.frequency)})</i>`),
        ].filter(Boolean).join("\n")
      : "No responsibilities written down yet.");
    return ok();
  }

  if (command === "skip") {
    await skipQueued(member.name, chatId);
    return ok();
  }

  if (command === "courier") {
    await sendMessage(chatId,
      "What happened at pickup? The ticket goes to whoever raises it.", kindButtons());
    return ok();
  }

  if (command === "tasks") {
    const list = await openTasks(member.name);
    if (!list.length) { await sendMessage(chatId, "Nothing open. 🎉"); return ok(); }
    await sendMessage(chatId, `<b>${list.length} open</b>`);
    for (const t of list) await sendMessage(chatId, taskLines(t), taskButtons(t.id));
    return ok();
  }

  // Anything else beginning with a slash is a command that does not exist.
  // It stops here: filing a mistyped command as a note is how an evening of
  // "Note saved" happened to someone who was only trying to reach a screen.
  if (command) {
    await sendMessage(chatId, [
      "<b>What I can do</b>",
      "",
      "/expense — record a spend",
      "/return — receive returned parcels by barcode",
      "/cancelled — mark pulled orders cancelled by barcode",
      "/transfer — money between the firms",
      "/punch — punch in or out",
      "/duty — your responsibilities",
      "/tasks — what is open for you",
      "/tickets — tickets needing a number",
      "/courier — courier boy did not come, or left parcels behind",
      "/note — today\u2019s note",
      "/stop — end scanning, or drop whatever is half-finished",
    ].join("\n"));
    return ok();
  }

  /*
   * A barcode scanner types the whole label and presses Enter, so while
   * receiving is on, a message is a parcel — not a note, not a ticket number.
   * This sits ahead of those so a scan is never filed as something else.
   */
  // Order numbers for parcels the courier boy left behind. This sits with the
  // scanning check rather than with notes, for the same reason: what is typed
  // next is the answer to a question the bot just asked, not a note.
  if (member.telegram_pending_handoff === "LBH") {
    await d.from("team_members")
      .update({ telegram_pending_handoff: null }).eq("name", member.name);
    await parcelsLeftBehind(text, member.name, chatId);
    return ok();
  }

  if (member.telegram_pending_scan && member.telegram_pending_return) {
    if (await resolveQueued(text, member.name, chatId, member.telegram_pending_return)) return ok();
  }

  if (member.telegram_pending_return) {
    /*
     * A scanner gun fired at a pile sends several codes in one message, one
     * per line, because the person does not press send between parcels. Taking
     * only a whole single-line message meant a four-parcel burst matched
     * nothing and came back as the help text, with none of them received.
     */
    const scans = text.split(/[\s,]+/).map((w) => w.trim())
      .filter((w) => /^[A-Za-z0-9_-]{4,40}$/.test(w));

    if (scans.length) {
      for (const scan of scans) {
        if (member.telegram_pending_return === "CANCEL") {
          await cancelScan(scan, member.name, chatId);
        } else {
          await receive(scan, member.name, chatId, member.telegram_pending_return);
        }
      }
      return ok();
    }

    await sendMessage(chatId,
      "That does not look like a barcode. Scan the parcel again, or send /stop to finish.");
    return ok();
  }

  // An expense being filled in takes the next message: the bot asked for the
  // amount a second ago, and nothing else can be meant by a bare number.
  if (await expenseText(member.name, chatId, text)) return ok();

  // A ticket number or a note, if one was asked for. This comes first: it is
  // always the answer to a question the bot just asked.
  if (member.telegram_pending_ticket) {
    const id = member.telegram_pending_ticket;
    const mode = member.telegram_pending_ticket_mode;
    if (mode === "risk") {
      // No ticket row exists yet for a flagged order: reporting it is what
      // creates one, and the number is the proof it was reported.
      const { data: o } = await d.from("orders")
        .select<{ order_number: string | null; marketplace: string | null; firm: string | null; risk_reasons: unknown }>(
          "order_number,marketplace,firm,risk_reasons").eq("id", id).maybeSingle();
      const now = new Date().toISOString();
      await d.from("support_tickets").insert({
        ticket_date: now.slice(0, 10),
        platform: o?.marketplace ?? null,
        seller: o?.firm ?? null,
        issue: "Other Suspicious Activity",
        order_number: o?.order_number ?? null,
        note: riskIssue("RED", o?.risk_reasons),
        ticket_kind: "SUSPICIOUS",
        claim_key: "high_risk",
        ticket_id: text,
        status: "OPEN",
      });
      await d.from("team_members")
        .update({ telegram_pending_ticket: null, telegram_pending_ticket_mode: null })
        .eq("name", member.name);
      await sendMessage(chatId,
        `Recorded. Order <code>${esc(o?.order_number ?? "")}</code> · ticket <code>${esc(text)}</code>`);
      return ok();
    }

    const patch = mode === "id"
      ? { ticket_id: text, updated_at: new Date().toISOString() }
      : { note: text, updated_at: new Date().toISOString() };
    await d.from("support_tickets").update(patch).eq("id", id);
    await d.from("team_members")
      .update({ telegram_pending_ticket: null, telegram_pending_ticket_mode: null })
      .eq("name", member.name);
    await sendMessage(chatId, mode === "id"
      ? `Ticket number <code>${esc(text)}</code> saved.`
      : "Note saved.");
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

  // An evening note. Everything written that day is kept, not only the first
  // message — people remember things in pieces. The mark is good for that day
  // alone, so tomorrow's "ok" does not land on yesterday's note.
  if (member.telegram_pending_note) {
    if (member.telegram_pending_note === istToday()) {
      await d.from("daily_notes").insert({
        member: member.name, work_date: member.telegram_pending_note,
        note: text, via: "telegram",
      });
      await sendMessage(chatId, "Note saved. Thank you 🙏");
      return ok();
    }
    await d.from("team_members").update({ telegram_pending_note: null }).eq("name", member.name);
  }

  await sendMessage(chatId, "Send /expense for a spend, /transfer for money between firms, /tasks to see what is open, or /punch to punch in or out.");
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
