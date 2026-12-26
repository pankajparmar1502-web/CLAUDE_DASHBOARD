/**
 * Flagged orders, pushed to whoever reports them.
 *
 * A flagged order is only worth reporting on the day it is dispatched — after
 * that the parcel is gone and the marketplace will not act on it. So this runs
 * off the back of a Drive sync, when the day's labels have just landed, rather
 * than waiting for someone to open the screen.
 */
import { db } from "./db-facade";
import { dispatchDateFromPath, istToday } from "./ist";
import { esc, sendMessage, telegramReady } from "./telegram";
import { TICKET_OWNERS } from "./team";
import { riskIssue } from "../app/(app)/dashboard/risk-issue";

export type Flagged = {
  id: string; order_number: string | null; marketplace: string | null;
  firm: string | null; sku: string | null; customer_name: string | null;
  city: string | null; state: string | null; amount: number | null;
  payment: string | null; risk_score: number | null; risk_reasons: unknown;
  drive_path: string | null;
};

/** Today's flagged orders that nobody has reported yet. */
export async function unreportedFlagged(day = istToday()): Promise<Flagged[]> {
  const d = db();
  const { data: orders } = await d.from("orders")
    .select<Flagged[]>("id,order_number,marketplace,firm,sku,customer_name,city,state,amount,payment,risk_score,risk_reasons,drive_path")
    .eq("risk_level", "RED").order("risk_score", { ascending: false }).limit(500);

  const today = (orders ?? []).filter((o) => dispatchDateFromPath(o.drive_path) === day);
  if (!today.length) return [];

  const numbers = today.map((o) => o.order_number).filter(Boolean) as string[];
  if (!numbers.length) return today;

  const { data: raised } = await d.from("support_tickets")
    .select<{ order_number: string | null }[]>("order_number")
    .in("order_number", numbers).eq("ticket_kind", "SUSPICIOUS");
  const done = new Set((raised ?? []).map((r) => r.order_number));
  return today.filter((o) => !done.has(o.order_number));
}

export function flaggedLines(o: Flagged): string {
  const reasons = Array.isArray(o.risk_reasons) ? (o.risk_reasons as string[]) : [];
  const where = [o.city, o.state].filter(Boolean).join(", ");
  return [
    `<b>${esc(riskIssue("RED", o.risk_reasons))}</b>`,
    o.order_number ? `Order: <code>${esc(o.order_number)}</code>` : null,
    [o.marketplace, o.firm].filter(Boolean).join(" · ") || null,
    o.sku ? `SKU: ${esc(o.sku)}` : null,
    where ? esc(where) : null,
    o.payment ? esc(o.payment) : null,
    reasons.length > 1 ? `\n${reasons.slice(0, 4).map((r) => `• ${esc(r)}`).join("\n")}` : null,
  ].filter(Boolean).join("\n");
}

export const flaggedButtons = (o: Flagged) => [[
  { text: "🎫 Reported — add number", callback_data: `rrisk:${o.id}` },
]];

/**
 * Send the day's flagged orders to the person who reports them.
 *
 * Returns how many went out. Silent when Telegram is not set up or that
 * person has not linked a chat — neither should stop a sync.
 */
export async function pushFlagged(day = istToday()): Promise<number> {
  if (!telegramReady()) return 0;

  const owner = TICKET_OWNERS["High risk"];
  const d = db();
  const { data: member } = await d.from("team_members")
    .select<{ telegram_chat_id: string | null }>("telegram_chat_id").eq("name", owner).maybeSingle();
  const chat = member?.telegram_chat_id;
  if (!chat) return 0;

  const list = await unreportedFlagged(day);
  if (!list.length) return 0;

  await sendMessage(chat,
    `<b>${list.length} flagged order${list.length === 1 ? "" : "s"}</b> in today's dispatch`);
  // Ten at a time. These are reported on the day or not at all, so the rest
  // stay on the screen rather than being queued for tomorrow.
  for (const o of list.slice(0, 10)) {
    await sendMessage(chat, flaggedLines(o), flaggedButtons(o));
  }
  if (list.length > 10) {
    await sendMessage(chat, `…and ${list.length - 10} more. Open the dashboard for the rest.`);
  }
  return Math.min(list.length, 10);
}
