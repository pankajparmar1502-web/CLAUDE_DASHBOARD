/*
 * Handing a courier problem to the person whose job it is to raise the ticket.
 *
 * Two things go wrong at pickup, and in both the person who sees it is not the
 * person who reports it: Naitry notices, Badal and Komal ben raise the ticket.
 * Passing that on by voice gets forgotten by evening, so the bot turns what
 * she saw into a task on the right phone, with the order numbers attached.
 */
import { db } from "./db-facade";
import { istToday } from "./ist";
import { announceTask } from "./task-notify";
import { esc, sendMessage } from "./telegram";
import { findOrder } from "./return-bot";
import { payload } from "./rows";

/** Who raises the ticket for each kind of pickup trouble. */
export const HANDOFF_OWNERS = {
  none: { owner: "Badal", label: "Courier boy did not come" },
  lbh: { owner: "Komal", label: "Parcels left behind" },
} as const;

/** Today's parcels for one courier partner, counted as they were reported. */
async function countFor(partner: Partner, day: string): Promise<number> {
  const folderDay = day.split("-").reverse().join("-");
  const { data } = await db().from("orders")
    .select<{ marketplace: string | null; courier: string | null; route_code: string | null }[]>(
      "marketplace,courier,route_code")
    .eq("marketplace", partner.market)
    .like("drive_path", `%${folderDay}%`);
  return (data ?? []).filter((r) => belongsTo(partner, r)).length;
}

export type HandoffKind = keyof typeof HANDOFF_OWNERS;

/** The marketplaces whose couriers come to the godown. */
const COURIERS = ["Flipkart", "Meesho", "Amazon"] as const;

/*
 * The courier partners that actually turn up, and the words their labels use.
 *
 * One partner prints its name several ways across marketplaces and months
 * ("Valmo", "ValmoPlus", "VALMO"), so each is matched on the words below
 * rather than on an exact name.
 */
export type Partner = {
  key: string; label: string; market: string;
  /** Words the label prints for this partner, lowercased. */
  match: string[];
  /** Flipkart only: large parcels carry SAT in the route code, the rest do not. */
  large?: boolean;
};

export const PARTNERS: Partner[] = [
  { key: "valmo", label: "Valmo", market: "Meesho", match: ["valmo"] },
  { key: "mdel", label: "Delhivery", market: "Meesho", match: ["delhivery"] },
  { key: "shadowfax", label: "Shadowfax", market: "Meesho", match: ["shadowfax"] },
  { key: "xpressbees", label: "Xpress Bees", market: "Meesho", match: ["xpressbees", "xpress bees"] },
  { key: "ekartl", label: "Ekart Large", market: "Flipkart", match: ["ekart", "e-kart"], large: true },
  { key: "ekartn", label: "Ekart Non-Large", market: "Flipkart", match: ["ekart", "e-kart"], large: false },
  { key: "fdel", label: "Delhivery", market: "Flipkart", match: ["delhivery"] },
];

/** Whether one order belongs to a partner, by what its own label printed. */
export function belongsTo(
  partner: Partner, order: { marketplace: string | null; courier: string | null; route_code: string | null },
): boolean {
  if (order.marketplace !== partner.market) return false;
  const courier = (order.courier ?? "").toLowerCase();
  if (!partner.match.some((w) => courier.includes(w))) return false;
  if (partner.large === undefined) return true;
  // A large parcel is routed through the SAT hub, and nothing else on the
  // label says large — so the route code is what tells them apart.
  const isLarge = /sat/i.test(order.route_code ?? "");
  return isLarge === partner.large;
}

export const partnerButtons = (market: string) => {
  const rows = PARTNERS.filter((p) => p.market === market)
    .map((p) => [{ text: p.label, callback_data: `hp:${p.key}` }]);
  return [...rows, [{ text: "↩️ Order numbers instead", callback_data: "hk:lbh" }]];
};

export const marketButtons = () => [
  [{ text: "Meesho", callback_data: "hm:Meesho" }, { text: "Flipkart", callback_data: "hm:Flipkart" }],
  [{ text: "Only some parcels — I will send order numbers", callback_data: "hk:lbh" }],
];

export const kindButtons = () => [
  [{ text: "🚚 Courier boy did not come", callback_data: "hk:none" }],
  [{ text: "📦 Parcels left behind", callback_data: "hk:lbhpick" }],
];

export const courierButtons = () => [
  COURIERS.map((c) => ({ text: c, callback_data: `hn:${c}` })),
  [{ text: "Every courier", callback_data: "hn:All" }],
];

/**
 * Raise the task and tell both sides.
 *
 * The person reporting gets a line back naming who now carries it, because
 * otherwise she has no way of knowing the message went anywhere.
 */
async function handOver(
  kind: HandoffKind, title: string, notes: string, reporter: string, chat: string,
): Promise<void> {
  const { owner } = HANDOFF_OWNERS[kind];
  const { data } = await db().from("tasks")
    .insert(payload({
      title, assigned_to: owner, priority: "Urgent",
      status: "Open", due_date: istToday(), notes,
    }))
    .select("id,title,assigned_to,priority,due_date,notes")
    .maybeSingle<{
      id: string; title: string; assigned_to: string;
      priority: string; due_date: string | null; notes: string;
    }>();

  if (!data) {
    await sendMessage(chat, "Could not raise the task. Please tell " + esc(owner) + " directly.");
    return;
  }

  await announceTask(data, `🚚 <b>From ${esc(reporter)}</b> — please raise this ticket.`);
  await sendMessage(chat, `✅ Sent to <b>${esc(owner)}</b> — ${esc(title)}`);
}

/** Courier boy did not turn up: Badal raises the ticket, no further detail needed. */
export async function courierMissing(
  courier: string, reporter: string, chat: string,
): Promise<void> {
  const who = courier === "All" ? "No courier boy" : `The ${courier} courier boy`;
  await handOver("none",
    courier === "All"
      ? "Raise a ticket — no courier boy came for pickup"
      : `Raise a ticket — ${courier} courier boy did not come`,
    `${who} came for pickup today. Reported by ${reporter}.`,
    reporter, chat);
}

/**
 * A whole courier's load was left behind.
 *
 * The order numbers are not asked for: there can be hundreds, and what Komal
 * needs on the ticket is the partner and the day, not a list to retype.
 */
export async function partnerLeftBehind(
  key: string, reporter: string, chat: string,
): Promise<void> {
  const partner = PARTNERS.find((p) => p.key === key);
  if (!partner) { await sendMessage(chat, "That courier is not on the list."); return; }

  const day = istToday();
  const parcels = await countFor(partner, day);

  await db().from("order_not_picked").insert(payload({
    courier: partner.label, marketplace: partner.market,
    order_count: parcels, dispatch_day: day, reported_by: reporter,
  }));

  await handOver("lbh",
    `Raise a ticket — ${partner.market} ${partner.label} did not pick up`,
    [`${partner.label} did not collect today\u2019s ${partner.market} parcels.`,
      parcels ? `About ${parcels} parcel${parcels === 1 ? "" : "s"} are waiting.` : null,
      `Reported by ${reporter}.`].filter(Boolean).join("\n"),
    reporter, chat);
}

/**
 * Parcels the courier boy left behind: Komal ben raises the ticket, and she
 * needs the order numbers, so they travel with the task rather than after it.
 */
export async function parcelsLeftBehind(
  orders: string, reporter: string, chat: string,
): Promise<void> {
  // One per line, however they were typed — a list run together in one line is
  // what makes a ticket get raised for the wrong parcel.
  const list = orders.split(/[\s,;]+/).map((s) => s.trim()).filter(Boolean);
  if (!list.length) {
    await sendMessage(chat, "No order numbers in that. Send them again, separated by spaces or commas.");
    return;
  }

  /*
   * Each parcel is written down as well as described, so it shows on the
   * dashboard beside the flagged orders. A task alone is read once and
   * closed; these need to be visible until they actually leave.
   */
  const unknown: string[] = [];
  for (const num of list) {
    // Exactly one match is a parcel; several mean the number is ambiguous, so
    // it is kept as typed rather than pinned to the wrong order.
    const hits = await findOrder(num);
    const order = hits.length === 1 ? hits[0] : null;
    if (!order) unknown.push(num);
    await db().from("order_not_picked").insert(payload({
      order_id: order?.id ?? null,
      order_number: order?.order_number ?? num,
      reported_by: reporter,
    }));
  }

  await handOver("lbh",
    `Raise a ticket — ${list.length} parcel${list.length === 1 ? "" : "s"} left behind`,
    [`The courier boy did not take these parcels. Reported by ${reporter}.`, "",
      ...list.map((o) => `• ${o}`),
      unknown.length ? `\nNot found in today\u2019s orders: ${unknown.join(", ")}` : ""]
      .filter(Boolean).join("\n"),
    reporter, chat);

  if (unknown.length) {
    await sendMessage(chat,
      `⚠️ ${esc(unknown.join(", "))} \u2014 no order found, so ${unknown.length === 1 ? "it is" : "they are"} `
      + "listed by the number you sent. Check the number if that looks wrong.");
  }
}
