/**
 * Marking orders cancelled at the desk, by barcode.
 *
 * The same shape as receiving returns: scan one after another, nothing to tap.
 * A cancelled order is one that was labelled and then pulled before it went
 * out, so the label is in hand and the barcode is the quickest way to say
 * which order it was.
 */
import { db } from "./db-facade";
import { payload } from "./rows";
import { esc, sendMessage } from "./telegram";
import { findOrder } from "./return-bot";

/** How many orders this person has pulled today, for the running count. */
export async function cancelledToday(member: string): Promise<number> {
  const since = new Date(Date.now() - 16 * 60 * 60 * 1000).toISOString();
  const { data } = await db().from("order_exclusions")
    .select<{ id: string }[]>("id").eq("remark", member).gte("created_at", since)
    .is("restored_at", null);
  return data?.length ?? 0;
}

export async function cancelScan(scan: string, member: string, chat: string): Promise<void> {
  const orders = await findOrder(scan);

  if (!orders.length) {
    await sendMessage(chat,
      `No order found for <code>${esc(scan.trim())}</code>.\n\n` +
      `Set the label aside and tell Pankaj.`);
    return;
  }
  if (orders.length > 1) {
    await sendMessage(chat,
      `<b>${orders.length} orders match those digits.</b> Scan the full barcode.`);
    return;
  }

  const o = orders[0]!;

  // Already pulled: say so rather than stack a second row, so a label scanned
  // twice in a pile does not read as two cancellations.
  const open = await db().from("order_exclusions")
    .select<{ id: string }[]>("id").eq("order_id", o.id).is("restored_at", null).limit(1);

  const detail = [o.sku, o.firm, o.marketplace].filter(Boolean).join(" \u00b7 ");

  if (open.data?.length) {
    await sendMessage(chat,
      `\u21bb <i>Already cancelled</i>${detail ? ` \u00b7 ${esc(detail)}` : ""}`);
    return;
  }

  const { data: made, error } = await db().from("order_exclusions").insert(payload({
    order_id: o.id, order_number: o.order_number, awb: o.awb,
    reason: "Cancelled at godown", remark: member, marked_by: null,
  })).select<{ id: string }[]>("id");

  if (error) { await sendMessage(chat, `Could not save: ${esc(error.message)}`); return; }

  const n = await cancelledToday(member);
  await sendMessage(chat,
    `\u274c <b>${n}</b> \u00b7 cancelled${detail ? ` \u00b7 ${esc(detail)}` : ""}`,
    made?.[0]?.id ? [[{ text: "\u21a9\ufe0f Undo this one", callback_data: `xc:${made[0]!.id}` }]] : undefined);
}

/** Take one back, for a label scanned by mistake. */
export async function undoCancel(id: string, chat: string): Promise<void> {
  await db().from("order_exclusions")
    .update(payload({ restored_at: new Date().toISOString() })).eq("id", id);
  await sendMessage(chat, "\u2713 Taken back \u2014 that order counts again.");
}
