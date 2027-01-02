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
import { payload } from "./rows";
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
 * What the barcode holds depends on the marketplace: a Flipkart label carries
 * the tracking number, a Meesho label the sub-order number. Both are tried,
 * because the person at the desk should not have to know which is which.
 *
 * A typed-in tail is allowed too, since a scanner that will not read a scuffed
 * label should not stop the work: six digits leave only a handful of clashes
 * across a month and a half, and those are offered as a choice, not guessed.
 */
export async function findReturns(scan: string): Promise<ReturnRow[]> {
  const raw = scan.trim();
  const cols = "id,order_number,awb,return_type,condition,received_at,received_by";

  const byAwb = await db().from("order_returns")
    .select<ReturnRow[]>(cols).eq("awb", raw).is("restored_at", null).limit(4);
  if (byAwb.data?.length) return byAwb.data;

  const byReturnAwb = await db().from("order_returns")
    .select<ReturnRow[]>(cols).eq("return_awb", raw).is("restored_at", null).limit(4);
  if (byReturnAwb.data?.length) return byReturnAwb.data;

  const byOrder = await db().from("order_returns")
    .select<ReturnRow[]>(cols).eq("order_number", raw).is("restored_at", null).limit(4);
  if (byOrder.data?.length) return byOrder.data;

  const tail = digits(raw);
  if (tail.length < 4) return [];

  const like = await db().from("order_returns")
    .select<ReturnRow[]>(cols).like("awb", `%${tail}`).is("restored_at", null)
    .order("returned_at", { ascending: false }).limit(4);
  return like.data ?? [];
}

type OrderRow = {
  id: string; order_number: string; awb: string | null;
  sku: string | null; firm: string | null; marketplace: string | null;
};

/**
 * The order behind a scan that has no return row yet.
 *
 * A parcel often reaches the godown before the marketplace file that declares
 * it returned. Refusing it would mean the pile waits on a sync, so the order
 * is looked up instead and the return is created from the desk.
 */
export async function findOrder(scan: string): Promise<OrderRow[]> {
  const raw = scan.trim();
  const cols = "id,order_number,awb,sku,firm,marketplace";

  const byOrder = await db().from("orders")
    .select<OrderRow[]>(cols).eq("order_number", raw).limit(4);
  if (byOrder.data?.length) return byOrder.data;

  const byAwb = await db().from("orders")
    .select<OrderRow[]>(cols).eq("awb", raw).limit(4);
  if (byAwb.data?.length) return byAwb.data;

  const tail = digits(raw);
  if (tail.length < 6) return [];

  const like = await db().from("orders")
    .select<OrderRow[]>(cols).like("awb", `%${tail}`).limit(4);
  return like.data ?? [];
}

/** Picked once, before the pile is scanned. */
export function modeButtons() {
  return [[
    { text: "\ud83d\udce6 RTO pile", callback_data: "rm:RTO" },
    { text: "\ud83d\udc64 Customer returns", callback_data: "rm:CUSTOMER_RETURN" },
  ], [
    { text: "\ud83d\udd00 Mixed \u2014 ask me each time", callback_data: "rm:ASK" },
  ]];
}

export function typeButtons(orderId: string) {
  return [[
    { text: "\ud83d\udce6 RTO", callback_data: `rn:RTO:${orderId}` },
    { text: "\ud83d\udc64 Customer return", callback_data: `rn:CUSTOMER_RETURN:${orderId}` },
  ]];
}

/** Create the return a scan proved, then ask what shape the parcel is in. */
export async function openReturn(
  orderId: string, type: string, member: string, chat: string,
  /** The barcode actually scanned off the return label, when it differs. */
  returnAwb?: string,
): Promise<void> {
  const { data } = await db().from("orders")
    .select<OrderRow[]>("id,order_number,awb,sku,firm,marketplace").eq("id", orderId).limit(1);
  const o = data?.[0];
  if (!o) { await sendMessage(chat, "That order is no longer in the dashboard."); return; }

  const existing = await db().from("order_returns")
    .select<{ id: string }[]>("id").eq("order_id", orderId).is("restored_at", null).limit(1);
  let id = existing.data?.[0]?.id;

  if (!id) {
    const { data: made, error } = await db().from("order_returns").insert(payload({
      order_id: o.id, order_number: o.order_number, awb: o.awb,
      return_awb: returnAwb ?? null,
      return_type: type, reason: "Received at godown", condition: CONDITIONS[0].label,
      remark: null, returned_at: new Date().toISOString(),
      marked_by: null, marked_by_email: null,
      received_at: new Date().toISOString(), received_by: member,
    })).select<{ id: string }[]>("id");
    if (error) { await sendMessage(chat, `Could not save: ${esc(error.message)}`); return; }
    id = made?.[0]?.id;
  }
  if (!id) { await sendMessage(chat, "Could not save that return."); return; }

  // A return already open keeps its row, but the code it came back under is
  // worth storing all the same: the next scan of it then finds this parcel.
  if (returnAwb) {
    await db().from("order_returns")
      .update(payload({ return_awb: returnAwb })).eq("id", id).is("return_awb", null);
  }

  const detail = [o.sku, o.firm, o.marketplace].filter(Boolean).join(" \u00b7 ");
  const n = await countToday(member);
  await sendMessage(chat,
    `\u2705 <b>${n}</b> \u00b7 ${esc(typeLabel(type))}${detail ? ` \u00b7 ${esc(detail)}` : ""} \u00b7 <i>opened</i>`,
    faultButtons(id));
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

/*
 * What can be wrong with a parcel once it is in hand.
 *
 * Every parcel is taken in as intact so the scanning never stops to ask, and
 * these sit under each one for the few that are not: broken, short of parts,
 * or somebody else's product altogether.
 */
export function faultButtons(id: string) {
  return [[
    { text: "\ud83d\udca5 Damaged", callback_data: `rc:dmg:${id}` },
    { text: "\ud83d\udd27 Incomplete", callback_data: `rc:miss:${id}` },
    { text: "\u21a9\ufe0f Wrong item", callback_data: `rc:wrong:${id}` },
  ]];
}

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
export async function receive(scan: string, member: string, chat: string, mode: string): Promise<void> {
  const found = await findReturns(scan);

  if (!found.length) {
    /*
     * No return row, but the order may well be here: the parcel usually beats
     * the marketplace's returns file home. Offer to open the return now rather
     * than send the parcel back to the pile to wait for a sync.
     */
    const orders = await findOrder(scan);
    if (orders.length === 1) {
      const o = orders[0]!;
      // The kind was settled when scanning began, so this one goes through
      // without a question too.
      if (mode !== "ASK") { await openReturn(o.id, mode, member, chat); return; }
      const detail = [o.sku, o.firm, o.marketplace].filter(Boolean).join(" \u00b7 ");
      await sendMessage(chat,
        `<b>Not marked returned yet.</b>\n<code>${esc(o.awb ?? o.order_number)}</code>\n` +
        `${detail ? `${esc(detail)}\n` : ""}\nWhich kind of return is it?`,
        typeButtons(o.id));
      return;
    }
    if (orders.length > 1) {
      await sendMessage(chat,
        `<b>${orders.length} orders match those digits.</b> Scan the full barcode.`);
      return;
    }

    await queueUnmatched(scan, member, chat);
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

  /*
   * One scan finishes the entry. Sorting the pile by kind happens before the
   * scanning starts, so the kind is already known, and nearly every parcel is
   * intact — so that is written straight away and the damaged one is a single
   * tap on its own line. Asking twice per parcel, across thirty-odd a day,
   * is what made the old flow unusable.
   */
  const patch: Record<string, unknown> = {
    received_at: already ? r.received_at : new Date().toISOString(),
    received_by: member,
  };
  if (!r.condition || r.condition === "None") patch.condition = CONDITIONS[0].label;
  if (mode !== "ASK" && !r.return_type) patch.return_type = mode;
  await db().from("order_returns").update(payload(patch)).eq("id", r.id);

  const n = await countToday(member);
  await sendMessage(chat,
    `\u2705 <b>${n}</b> \u00b7 ${esc(typeLabel(r.return_type ?? mode))}` +
    `${detail ? ` \u00b7 ${esc(detail)}` : ""}` +
    `${already ? " \u00b7 <i>scanned again</i>" : ""}`,
    faultButtons(r.id));
}

/** How many parcels this person has taken in today, for the running count. */
export async function countToday(member: string): Promise<number> {
  const since = new Date(Date.now() - 16 * 60 * 60 * 1000).toISOString();
  const { data } = await db().from("order_returns")
    .select<{ id: string }[]>("id").eq("received_by", member).gte("received_at", since);
  return data?.length ?? 0;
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


/*
 * A barcode that matches nothing, held until the order number arrives.
 *
 * The courier prints a fresh tracking number on the return label, and that
 * number was never on the outward parcel, so there is nothing here to match.
 * The order number is printed on the same label, so it is asked for — and
 * once it is given the scanned code is stored, so the same parcel, and any
 * future one from that courier run, is recognised straight away.
 */
export async function queueUnmatched(scan: string, member: string, chat: string): Promise<void> {
  const code = scan.trim();
  const { data } = await db().from("team_members")
    .select<{ telegram_pending_scan: string | null }[]>("telegram_pending_scan")
    .eq("name", member).limit(1);

  const queue = (data?.[0]?.telegram_pending_scan ?? "").split(",").filter(Boolean);
  if (!queue.includes(code)) queue.push(code);

  await db().from("team_members")
    .update(payload({ telegram_pending_scan: queue.join(",") })).eq("name", member);

  // Only the parcel in hand is asked about; the rest wait their turn, so the
  // answer can never be filed against the wrong barcode.
  if (queue[0] === code) {
    await sendMessage(chat,
      `\u2753 <code>${esc(code)}</code> is not in the dashboard \u2014 a return label `
      + `carries its own tracking number.\n\nSend the <b>order number</b> printed on that label.`);
  } else {
    await sendMessage(chat,
      `\u2753 <code>${esc(code)}</code> set aside too. Answer for `
      + `<code>${esc(queue[0] as string)}</code> first.`);
  }
}

/**
 * The order number for the barcode at the head of the queue.
 *
 * Returns false when the text names no order, so the caller can tell the
 * difference between a wrong number and a parcel that is now filed.
 */
export async function resolveQueued(
  text: string, member: string, chat: string, mode: string,
): Promise<boolean> {
  const { data } = await db().from("team_members")
    .select<{ telegram_pending_scan: string | null }[]>("telegram_pending_scan")
    .eq("name", member).limit(1);

  const queue = (data?.[0]?.telegram_pending_scan ?? "").split(",").filter(Boolean);
  const code = queue[0];
  if (!code) return false;

  const orders = await findOrder(text);
  if (orders.length !== 1) {
    await sendMessage(chat, orders.length
      ? `<b>${orders.length} orders match that.</b> Send the full order number.`
      : `No order found for <code>${esc(text.trim())}</code>. Check the number on the label, `
        + `or send /skip to set this parcel aside.`);
    return true;
  }

  const o = orders[0]!;
  await openReturn(o.id, mode === "ASK" ? "RTO" : mode, member, chat, code);

  const rest = queue.slice(1);
  await db().from("team_members")
    .update(payload({ telegram_pending_scan: rest.join(",") || null })).eq("name", member);

  if (rest.length) {
    await sendMessage(chat,
      `Next: send the <b>order number</b> for <code>${esc(rest[0] as string)}</code>.`);
  }
  return true;
}

/** Give up on the barcode in hand and move to the next one. */
export async function skipQueued(member: string, chat: string): Promise<void> {
  const { data } = await db().from("team_members")
    .select<{ telegram_pending_scan: string | null }[]>("telegram_pending_scan")
    .eq("name", member).limit(1);

  const queue = (data?.[0]?.telegram_pending_scan ?? "").split(",").filter(Boolean);
  const dropped = queue.shift();
  await db().from("team_members")
    .update(payload({ telegram_pending_scan: queue.join(",") || null })).eq("name", member);

  await sendMessage(chat, dropped
    ? `Set aside: <code>${esc(dropped)}</code>. Keep it apart and tell Pankaj.`
      + (queue.length ? `\n\nNext: order number for <code>${esc(queue[0] as string)}</code>.` : "")
    : "Nothing was waiting.");
}
