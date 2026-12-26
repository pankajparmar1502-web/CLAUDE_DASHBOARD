/**
 * Open tickets, as they read on a phone.
 *
 * A ticket already saved here has been written down; what is usually missing
 * is the number the marketplace gave back. Without that number nobody can
 * chase it, so that is what the bot asks for.
 */
import { db } from "./db-facade";
import { esc } from "./telegram";
import { ownerForTicket } from "./team";
import { prettyDay } from "./ist";

export type OpenTicket = {
  id: string; platform: string | null; seller: string | null;
  issue: string | null; order_number: string | null; ticket_id: string | null;
  ticket_date: string | null; ticket_kind: string | null; note: string | null;
  nudged_on: string | null;
};

export const TICKET_COLUMNS =
  "id,platform,seller,issue,order_number,ticket_id,ticket_date,ticket_kind,note,nudged_on";

/** Every open ticket, oldest first. */
export async function readOpenTickets(): Promise<OpenTicket[]> {
  const { data } = await db().from("support_tickets")
    .select<OpenTicket[]>(TICKET_COLUMNS)
    .eq("status", "OPEN").order("ticket_date").limit(1000);
  return data ?? [];
}

/** A ticket with no number against it has not actually been raised yet. */
export const needsNumber = (t: OpenTicket) => !(t.ticket_id ?? "").trim();

export function ticketLines(t: OpenTicket): string {
  const where = [t.platform, t.seller].filter(Boolean).join(" · ");
  return [
    `<b>${esc(t.issue ?? "Ticket")}</b>`,
    t.order_number ? `Order: <code>${esc(t.order_number)}</code>` : null,
    where ? esc(where) : null,
    t.ticket_date ? `Likha gaya: ${prettyDay(t.ticket_date)}` : null,
    t.ticket_id ? `Ticket no: <code>${esc(t.ticket_id)}</code>` : "<i>Ticket number abhi nahi hai</i>",
    t.note ? `\n${esc(t.note)}` : null,
  ].filter(Boolean).join("\n");
}

export function ticketButtons(t: OpenTicket) {
  return [[
    { text: needsNumber(t) ? "🎫 Number daalein" : "🎫 Number badlein", callback_data: `tid:${t.id}` },
    { text: "📝 Note", callback_data: `tnote:${t.id}` },
  ], [
    { text: "✅ Ho gaya", callback_data: `tclose:${t.id}` },
  ]];
}

/** Tickets grouped by the person who has to deal with them. */
export function byOwner(tickets: OpenTicket[]): Map<string, OpenTicket[]> {
  const m = new Map<string, OpenTicket[]>();
  for (const t of tickets) {
    const who = ownerForTicket(t.ticket_kind, t.issue);
    m.set(who, [...(m.get(who) ?? []), t]);
  }
  return m;
}
