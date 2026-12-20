"use server";
import { revalidatePath } from "next/cache";
import { requireStaff } from "@/lib/auth";
import { db } from "@/lib/db-facade";

export type TicketResult = { ok: boolean; message: string };

/**
 * The ticket vocabulary the table will accept.
 *
 * These lists are enforced by check constraints carried over from the first
 * build: a suspicious ticket must name one of eight issues, and the kind is
 * either GENERAL or SUSPICIOUS. Our own longer wording goes in the note, where
 * nothing constrains it.
 */
const SUSPICIOUS_ISSUES = [
  "Fake / Incomplete Address",
  "Suspected Buyer Abuse",
  "Multiple Accounts / Repeat Abuse",
  "Invalid / Wrong Contact Number",
  "High COD Risk",
  "Frequent / Serial Returns",
  "Duplicate Order",
  "Other Suspicious Activity",
] as const;

/** Which of the eight a flagged order's reasons come closest to. */
function suspiciousIssue(text: string): string {
  const k = text.toLowerCase();
  if (k.includes("duplicate")) return "Duplicate Order";
  if (k.includes("address") && (k.includes("same") || k.includes("similar"))) {
    return "Multiple Accounts / Repeat Abuse";
  }
  if (k.includes("incomplete") || k.includes("missing") || k.includes("fake")) {
    return "Fake / Incomplete Address";
  }
  if (k.includes("return")) return "Frequent / Serial Returns";
  if (k.includes("phone") || k.includes("contact") || k.includes("number is")) {
    return "Invalid / Wrong Contact Number";
  }
  if (k.includes("cod")) return "High COD Risk";
  if (k.includes("same name") || k.includes("repeat")) return "Suspected Buyer Abuse";
  return "Other Suspicious Activity";
}

export type TicketInput = {
  platform: string;
  seller: string;
  issue: string;
  note: string;
  orderNumber: string;
  /** Where this came from: a fee the card found, or a risky order. */
  kind: string;
  courier?: string;
};

/**
 * Record a ticket we owe the marketplace.
 *
 * The ticket is raised on the marketplace's own site - that is where the reply
 * and any refund live - so what is kept here is the fact that we raised it,
 * with the wording, so the same overcharge is not chased twice and an
 * unanswered one can be found again weeks later.
 */
export async function raiseTicket(input: TicketInput): Promise<TicketResult> {
  const staff = await requireStaff();

  const headline = input.issue.trim();
  if (!headline) return { ok: false, message: "Say what the ticket is about." };

  const suspicious = input.kind !== "fee_overcharge";
  const ticketKind = suspicious ? "SUSPICIOUS" : "GENERAL";
  const issue = suspicious
    ? suspiciousIssue(`${headline} ${input.note}`)
    : headline;

  const order = input.orderNumber.trim();
  const d = db();

  if (order) {
    // One ticket per order for a flagged order - the eight issue names are
    // broad, and a second ticket on the same parcel helps nobody. A fee is
    // different: shipping, the fixed fee and the commission on one order are
    // three separate claims.
    const query = d.from("support_tickets").select("id").eq("order_number", order);
    const { data: already } = suspicious
      ? await query.eq("ticket_kind", "SUSPICIOUS").limit(1)
      : await query.eq("issue", issue).limit(1);
    if (already?.length) {
      return { ok: false, message: "Already raised for this order." };
    }
  }

  const { error } = await d.from("support_tickets").insert({
    ticket_date: new Date().toISOString().slice(0, 10),
    platform: input.platform.trim() || null,
    seller: input.seller.trim() || null,
    issue,
    order_number: order || null,
    // Our own wording, which the issue list is too narrow to hold.
    note: [headline, "", input.note.trim()].join("\n").trim() || null,
    courier_partner: input.courier?.trim() || null,
    ticket_kind: ticketKind,
    status: "OPEN",
    created_by: staff.id,
    created_by_email: staff.email || null,
  });
  if (error) return { ok: false, message: error.message };

  revalidatePath("/team-breakdown");
  revalidatePath("/dashboard");
  return { ok: true, message: "Ticket recorded. Raise it on the marketplace with the copied wording." };
}

/** Mark one resolved once the marketplace has answered. RESOLVED is the word the table accepts. */
export async function closeTicket(id: string, note: string): Promise<TicketResult> {
  await requireStaff();
  const { error } = await db().from("support_tickets")
    .update({ status: "RESOLVED", note: note.trim() || null, updated_at: new Date().toISOString() })
    .eq("id", id);
  if (error) return { ok: false, message: error.message };
  revalidatePath("/team-breakdown");
  revalidatePath("/dashboard");
  return { ok: true, message: "Resolved." };
}

/**
 * The marketplace's own ticket number, typed in after raising it there.
 *
 * Until it is here, the ticket only exists in our list: nothing can be chased
 * and nothing can be proved. That is why a ticket does not count as raised
 * until this is filled in.
 */
export async function setTicketId(id: string, ticketId: string): Promise<TicketResult> {
  await requireStaff();
  const value = ticketId.trim();
  if (!value) return { ok: false, message: "Enter the ticket number the marketplace gave you." };
  const { error } = await db().from("support_tickets")
    .update({ ticket_id: value, updated_at: new Date().toISOString() })
    .eq("id", id);
  if (error) return { ok: false, message: error.message };
  revalidatePath("/team-breakdown");
  return { ok: true, message: "Saved." };
}

/** One more chase on a ticket that has not been answered. */
export async function logFollowUp(id: string, count: number): Promise<TicketResult> {
  await requireStaff();
  const now = new Date().toISOString();
  const { error } = await db().from("support_tickets")
    .update({ followed_up_at: now, followup_count: count + 1, updated_at: now })
    .eq("id", id);
  if (error) return { ok: false, message: error.message };
  revalidatePath("/team-breakdown");
  return { ok: true, message: "Follow-up noted." };
}

/**
 * One ticket covering many orders of the same account.
 *
 * A marketplace answers a batch of identical claims with a single ticket
 * number, so raising them one at a time only multiplies the chasing. A row is
 * still written per order - that is what keeps each one from being claimed
 * twice - and they all carry the same number once it is typed in.
 */
export async function raiseTicketBatch(input: {
  platform: string; seller: string; issue: string; note: string;
  orders: string[]; kind: string;
  /** Which claim this is, so the merged ticket can be found again. */
  claimKey: string;
}): Promise<TicketResult & { ids?: string[] }> {
  const staff = await requireStaff();

  const headline = input.issue.trim();
  const orders = [...new Set(input.orders.map((o) => o.trim()).filter(Boolean))];
  if (!headline) return { ok: false, message: "Say what the ticket is about." };
  if (!orders.length) return { ok: false, message: "Nothing left to raise here." };

  const suspicious = input.kind !== "fee_overcharge";
  const issue = suspicious ? "Other Suspicious Activity" : headline;
  const now = new Date().toISOString();

  const d = db();
  const { data: already } = await d.from("support_tickets")
    .select("order_number").in("order_number", orders).eq("claim_key", input.claimKey);
  const done = new Set(((already ?? []) as { order_number: string | null }[]).map((r) => r.order_number));
  const fresh = orders.filter((o) => !done.has(o));
  if (!fresh.length) return { ok: false, message: "Already raised for these orders." };

  const { data, error } = await d.from("support_tickets").insert(fresh.map((order) => ({
    ticket_date: now.slice(0, 10),
    platform: input.platform.trim() || null,
    seller: input.seller.trim() || null,
    issue,
    order_number: order,
    note: [headline, "", input.note.trim()].join("\n").trim() || null,
    ticket_kind: suspicious ? "SUSPICIOUS" : "GENERAL",
    claim_key: input.claimKey,
    status: "OPEN",
    created_by: staff.id,
    created_by_email: staff.email || null,
  }))).select("id");
  if (error) return { ok: false, message: error.message };

  revalidatePath("/team-breakdown");
  return {
    ok: true,
    message: `${fresh.length} order${fresh.length === 1 ? "" : "s"} recorded. Raise one ticket on the marketplace and put its number in.`,
    ids: ((data ?? []) as { id: string }[]).map((r) => r.id),
  };
}

/** The one number the marketplace gave for a batch, written to all of them. */
export async function setTicketIdForOrders(
  orders: string[], claimKey: string, ticketId: string,
): Promise<TicketResult> {
  await requireStaff();
  const value = ticketId.trim();
  if (!value) return { ok: false, message: "Enter the ticket number the marketplace gave you." };
  const list = [...new Set(orders.filter(Boolean))];
  if (!list.length) return { ok: false, message: "No orders to update." };

  const { error } = await db().from("support_tickets")
    .update({ ticket_id: value, updated_at: new Date().toISOString() })
    .in("order_number", list).eq("claim_key", claimKey);
  if (error) return { ok: false, message: error.message };
  revalidatePath("/team-breakdown");
  return { ok: true, message: "Saved." };
}

/** One more chase recorded against every ticket in a batch. */
export async function logFollowUpMany(ids: string[]): Promise<TicketResult> {
  await requireStaff();
  const list = [...new Set(ids.filter(Boolean))];
  if (!list.length) return { ok: false, message: "Nothing to chase." };

  const d = db();
  const { data } = await d.from("support_tickets")
    .select("id,followup_count").in("id", list);
  const counts = new Map(((data ?? []) as { id: string; followup_count: number | null }[])
    .map((r) => [r.id, r.followup_count ?? 0]));

  const now = new Date().toISOString();
  for (const id of list) {
    const { error } = await d.from("support_tickets")
      .update({ followed_up_at: now, followup_count: (counts.get(id) ?? 0) + 1, updated_at: now })
      .eq("id", id);
    if (error) return { ok: false, message: error.message };
  }
  revalidatePath("/team-breakdown");
  return { ok: true, message: "Chase recorded." };
}
