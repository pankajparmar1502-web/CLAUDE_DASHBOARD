/**
 * Receiving returns at the godown, by barcode.
 *
 * The marketplace already tells the dashboard that a parcel was returned, so
 * the return rows exist. What nothing records is the parcel actually arriving
 * here and what state it was in — and condition is what decides whether the
 * stock goes back on the shelf. Blank condition counts as good, so a damaged
 * parcel that nobody marks quietly inflates stock.
 *
 * So this is not data entry. It is the receiving desk: scan the label, the bot
 * names the product, one tap says what shape it is in.
 */
import { db } from "./db-facade";
import { esc, sendMessage } from "./telegram";

/** What the shelf cares about. "Damaged" is the only one that holds stock back. */
export const CONDITIONS = [
  { key: "ok", label: "Intact / Resellable" },
  { key: "dmg", label: "Damaged" },
  { key: "miss", label: "Missing parts" },
  { key: "wrong", label: "Wrong item" },
] as const;

type ReturnRow = {
  id: string; order_number: string | null; awb: string | null;
  return_type: string | null; condition: string | null;
  received_at: string | null; received_by: string | null;
};

const digits = (s: string) => s.replace(/\D/g, "");

/**
 * Find the return a scan refers to.
 *
 * A USB scanner types the whole barcode, so an exact match is the usual case.
 * A typed-in tail is allowed too, because a scanner that will not read a
 * scuffed label should not stop the work: six digits leave only a handful of
 * clashes across a month and a half of returns, and those are offered as a
 * choice rather than guessed at.
 */
export async function findReturns(scan: string): Promise<ReturnRow[]> {
  const raw = scan.trim();
  const cols = "id,order_number,awb,return_type,condition,received_at,received_by";

  const exact = await db().from("order_returns")
    .select<ReturnRow[]>(cols).eq("awb", raw).is("restored_at", null).limit(4);
  if (exact.data?.length) return exact.data;

  const tail = digits(raw);
  if (tail.length < 4) return [];

  const like = await db().from("order_returns")
    .select<ReturnRow[]>(cols).like("awb", `%${tail}`).is("restored_at", null)
    .order("returned_at", { ascending: false }).limit(4);
  return like.data ?? [];
}

/** The product behind a return, for the reply. */
export async function returnDetail(r: ReturnRow): Promise<string> {
  if (!r.order_number) return "";
  const { data } = await db().from("orders")
    .select<{ sku: string | null; firm: string | null; marketplace: string | null }[]>(
      "sku,firm,marketplace")
    .eq("order_number", r.order_number).limit(1);
  const o = data?.[0];
  if (!o) return "";
  return [o.sku, o.firm, o.marketplace].filter(Boolean).join(" \u00b7 ");
}

const typeLabel = (t: string | null) =>
  t === "CUSTOMER_RETURN" ? "Customer return" : t === "RTO" ? "RTO" : (t ?? "Return");

export function conditionButtons(id: string) {
  return [
    [{ text: "\u2705 Intact", callback_data: `rc:ok:${id}` },
     { text: "\ud83d\udca5 Damaged", callback_data: `rc:dmg:${id}` }],
    [{ text: "\ud83d\udd27 Missing parts", callback_data: `rc:miss:${id}` },
     { text: "\u21a9\ufe0f Wrong item", callback_data: `rc:wrong:${id}` }],
  ];
}

/**
 * Mark a scanned parcel as arrived.
 *
 * Receiving is recorded on the scan itself, not on the condition tap: a parcel
 * scanned and then left without a tap has still reached the godown, and that
 * is worth knowing even when nobody said what state it was in.
 */
export async function receive(scan: string, member: string, chat: string): Promise<void> {
  const found = await findReturns(scan);

  if (!found.length) {
    await sendMessage(chat,
      `No return found for <code>${esc(scan.trim())}</code>.\n\n` +
      `It may not be in the dashboard yet, or the parcel was never marked returned by the marketplace. ` +
      `Set it aside and tell Pankaj.`);
    return;
  }

  if (found.length > 1) {
    const lines = found.map((r, i) =>
      `${i + 1}. <code>${esc(r.awb ?? "")}</code> \u2014 ${esc(typeLabel(r.return_type))}`);
    await sendMessage(chat,
      `<b>${found.length} parcels end with those digits.</b>\nScan the full barcode, or send the full tracking number:\n\n` +
      lines.join("\n"));
    return;
  }

  const r = found[0]!;
  const detail = await returnDetail(r);
  const already = Boolean(r.received_at);

  if (!already) {
    await db().from("order_returns").update({
      received_at: new Date().toISOString(), received_by: member,
    }).eq("id", r.id);
  }

  const head = already
    ? `<b>Already received</b> \u2014 scanned again`
    : `<b>Received</b>`;

  await sendMessage(chat,
    `${head}\n<code>${esc(r.awb ?? "")}</code>\n` +
    `${esc(typeLabel(r.return_type))}${detail ? ` \u00b7 ${esc(detail)}` : ""}\n\n` +
    (r.condition && r.condition !== "None"
      ? `Condition: <b>${esc(r.condition)}</b>`
      : `What shape is it in?`),
    conditionButtons(r.id));
}

/** One tap sets the condition, which is what decides whether stock counts. */
export async function setCondition(id: string, key: string, chat: string): Promise<string> {
  const found = CONDITIONS.find((c) => c.key === key);
  if (!found) return "Unknown";

  await db().from("order_returns").update({ condition: found.label }).eq("id", id);

  const note = found.key === "dmg"
    ? "Damaged \u2014 this one will not count back into stock."
    : `${found.label} \u2014 counts back into stock.`;

  await sendMessage(chat, `\u2713 ${esc(note)}`);
  return found.label;
}
