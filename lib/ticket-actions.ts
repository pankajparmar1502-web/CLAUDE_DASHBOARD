"use server";
import { revalidatePath } from "next/cache";
import { requireStaff } from "@/lib/auth";
import { db } from "@/lib/db-facade";

export type TicketResult = { ok: boolean; message: string };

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

  const issue = input.issue.trim();
  if (!issue) return { ok: false, message: "Say what the ticket is about." };

  const order = input.orderNumber.trim();
  const d = db();

  if (order) {
    const { data: already } = await d.from("support_tickets")
      .select("id,status").eq("order_number", order).eq("issue", issue).limit(1);
    if (already?.length) {
      return { ok: false, message: "A ticket for this order and issue is already recorded." };
    }
  }

  const { error } = await d.from("support_tickets").insert({
    ticket_date: new Date().toISOString().slice(0, 10),
    platform: input.platform.trim() || null,
    seller: input.seller.trim() || null,
    issue,
    order_number: order || null,
    note: input.note.trim() || null,
    courier_partner: input.courier?.trim() || null,
    ticket_kind: input.kind,
    status: "OPEN",
    created_by: staff.id,
    created_by_email: staff.email || null,
  });
  if (error) return { ok: false, message: error.message };

  revalidatePath("/team-breakdown");
  revalidatePath("/dashboard");
  return { ok: true, message: "Ticket recorded. Raise it on the marketplace with the copied wording." };
}

/** Mark one closed once the marketplace has answered. */
export async function closeTicket(id: string, note: string): Promise<TicketResult> {
  await requireStaff();
  const { error } = await db().from("support_tickets")
    .update({ status: "CLOSED", note: note.trim() || null, updated_at: new Date().toISOString() })
    .eq("id", id);
  if (error) return { ok: false, message: error.message };
  revalidatePath("/team-breakdown");
  revalidatePath("/dashboard");
  return { ok: true, message: "Closed." };
}
