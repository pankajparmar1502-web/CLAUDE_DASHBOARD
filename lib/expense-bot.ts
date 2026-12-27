/**
 * Logging an expense from a phone, in one line.
 *
 * The money is spent in the shop, in the market, at the courier's counter —
 * not at a desk. A question-and-answer wizard is four taps and three screens;
 * someone standing at a counter writes one line and puts the phone away. So
 * the bot asks once, parses what comes back, and shows what it understood.
 *
 * Nothing recorded this way counts until the firm's owner approves it. That
 * is the whole point: the person who spent and the person who answers for the
 * money are not always the same.
 */
import { db } from "./db-facade";
import { esc, sendMessage } from "./telegram";
import { firmsOwnedBy } from "./firms";
import { subCategoriesFor } from "./expenses";
import { istToday } from "./ist";
import { rupees } from "./utils";

/**
 * The categories, each with the short words someone would actually type.
 * Nobody writes "Courier / Freight Charges" on a phone.
 */
const CATEGORIES: { name: string; words: string[] }[] = [
  { name: "Purchase", words: ["purchase", "buy", "stock", "goods"] },
  { name: "Packaging Material", words: ["packaging", "packing", "pack", "tape", "box"] },
  { name: "Courier / Freight Charges", words: ["courier", "freight", "transport", "delivery"] },
  { name: "Fuel", words: ["fuel", "petrol", "diesel", "gas"] },
  { name: "Staff Salary & Expenses", words: ["salary", "staff", "wages", "labour", "tea", "food"] },
  { name: "Maintenance & Repairs", words: ["maintenance", "repair", "service", "fix"] },
  { name: "Repayment", words: ["repayment", "loan", "emi", "repay"] },
  { name: "One Time Capital Cost", words: ["capital", "asset", "machine", "furniture"] },
  { name: "Personal", words: ["personal", "self"] },
];

const MODES: { name: string; words: string[] }[] = [
  { name: "Cash", words: ["cash"] },
  { name: "UPI / GPay / PhonePe", words: ["upi", "gpay", "phonepe", "paytm", "online"] },
  { name: "NEFT", words: ["neft", "rtgs", "imps", "bank", "transfer"] },
  { name: "Debit/Credit Card", words: ["card", "debit", "credit"] },
  { name: "Cheque", words: ["cheque", "check"] },
];

const matchOne = <T extends { name: string; words: string[] }>(list: T[], text: string): T | null => {
  const t = text.trim().toLowerCase();
  if (!t) return null;
  return list.find((c) => c.words.some((w) => w === t))
    ?? list.find((c) => c.words.some((w) => w.startsWith(t) || t.startsWith(w)))
    ?? list.find((c) => c.name.toLowerCase().includes(t))
    ?? null;
};

const HELP = [
  "<b>New expense</b> — send it in one line:",
  "",
  "<code>amount, what for, paid to, how paid</code>",
  "",
  "Like:",
  "<code>450, courier, Gati, cash</code>",
  "<code>1200, packaging, Shah Traders, upi</code>",
  "<code>300, fuel</code>",
  "",
  "Only the first two are needed. Words that work for <i>what for</i>:",
  "<i>purchase, packaging, courier, fuel, salary, repair, repayment, capital, personal</i>",
].join("\n");

type Draft = { member: string; firm: string | null };

const draftOf = async (member: string): Promise<Draft | null> => {
  const { data } = await db().from("expense_drafts")
    .select<Draft>("member,firm").eq("member", member).maybeSingle();
  return data ?? null;
};

const put = (member: string, firm: string | null) =>
  db().from("expense_drafts").upsert({
    member, firm, step: "line", updated_at: new Date().toISOString(),
  });

export const clearDraft = (member: string) =>
  db().from("expense_drafts").delete().eq("member", member);

/** Start an entry: pick the firm only when there is a choice to make. */
export async function startExpense(member: string, chat: string): Promise<void> {
  const firms = firmsOwnedBy(member);
  if (!firms.length) {
    await sendMessage(chat, "No firm is assigned to you, so expenses cannot be booked from here.");
    return;
  }

  if (firms.length === 1) {
    await put(member, firms[0]);
    await sendMessage(chat, `${HELP}\n\nBooking to <b>${esc(firms[0])}</b>.`);
    return;
  }

  await put(member, null);
  await sendMessage(chat, "<b>New expense</b>\n\nWhich firm paid?",
    firms.map((f, i) => [{ text: f, callback_data: `xfirm:${i}` }]));
}

/** The firm button, for whoever carries more than one. */
export async function expenseButton(member: string, chat: string, data: string): Promise<string> {
  const [kind, rest] = data.split(":");

  if (kind === "xundo") {
    // Only ever its own pending row, and only while it is still pending.
    const { data: row } = await db().from("expenses")
      .select<{ id: string; status: string; entered_by: string | null }>("id,status,entered_by")
      .eq("id", rest).maybeSingle();
    if (!row || row.entered_by !== member) return "Not yours.";
    if (row.status !== "Pending") return "Already approved — ask the owner.";
    await db().from("expenses").delete().eq("id", rest);
    await sendMessage(chat, "Removed. Send /expense to enter it again.");
    return "Removed.";
  }

  if (kind === "xfirm") {
    const firm = firmsOwnedBy(member)[Number(rest)];
    if (!firm) return "Not your firm.";
    await put(member, firm);
    await sendMessage(chat, `${HELP}\n\nBooking to <b>${esc(firm)}</b>.`);
    return "Now send the line.";
  }

  return "";
}

/**
 * The one line. Returns true when it was an expense being filled in, so the
 * webhook knows the message has been dealt with.
 */
export async function expenseText(member: string, chat: string, text: string): Promise<boolean> {
  const draft = await draftOf(member);
  if (!draft) return false;
  if (!draft.firm) {
    await sendMessage(chat, "Pick the firm first, with the buttons above.");
    return true;
  }

  // Commas are easier to type on a phone than pipes, so both work. The
  // thousands comma in "2,500" goes first, or the amount splits in half and
  // the line reads as ₹2.
  // A comma sitting between two digits is a thousands separator, never a
  // field break — "1,25,000" is one amount. A real field break always has a
  // space or a letter after it.
  const parts = text.replace(/(\d),(?=\d)/g, "$1")
    .split(/[|,]/).map((p) => p.trim());
  const amount = Number((parts[0] ?? "").replace(/[^0-9.]/g, ""));

  if (!Number.isFinite(amount) || amount <= 0) {
    await sendMessage(chat, `That did not start with an amount.\n\n${HELP}`);
    return true;
  }

  const category = matchOne(CATEGORIES, parts[1] ?? "");
  if (!category) {
    await sendMessage(chat, parts[1]
      ? `I could not tell what <b>${esc(parts[1])}</b> is.\n\n${HELP}`
      : `What was it for?\n\n${HELP}`);
    return true;
  }

  const mode = matchOne(MODES, parts[3] ?? "") ?? MODES[0];
  const paidTo = (parts[2] ?? "").trim();

  // Personal spends are split by whom they were for, and the name has to be
  // one the dashboard offers — otherwise the entry cannot be filed.
  let subCategory: string | null = null;
  const subs = subCategoriesFor(category.name);
  if (subs.length) {
    const found = subs.find((s) => s.toLowerCase() === paidTo.toLowerCase());
    if (!found) {
      await sendMessage(chat,
        `For <b>${esc(category.name)}</b>, the third part must be one of: <b>${esc(subs.join(", "))}</b>.\n\n` +
        `Like <code>${amount}, personal, ${esc(subs[0])}, cash</code>`);
      return true;
    }
    subCategory = found;
  }

  const { data: saved, error } = await db().from("expenses").insert({
    expense_date: istToday(),
    firm: draft.firm,
    category: category.name,
    sub_category: subCategory,
    amount,
    payment_mode: mode.name,
    paid_to: subCategory ? "" : paidTo,
    status: "Pending",
    entered_by: member,
    source: "telegram",
  }).select("id").maybeSingle<{ id: string }>();

  await clearDraft(member);

  if (error) {
    await sendMessage(chat, `Could not save that: ${esc(error.message)}`);
    return true;
  }

  // What it understood, read back — the only way to catch a word that matched
  // the wrong category before the owner sees it.
  await sendMessage(chat, [
    "✅ <b>Recorded — waiting for approval</b>",
    "",
    `<b>${rupees(amount)}</b> · ${esc(mode.name)}`,
    `${esc(draft.firm)} · ${esc(category.name)}${subCategory ? ` · ${esc(subCategory)}` : ""}`,
    paidTo && !subCategory ? `To: ${esc(paidTo)}` : null,
    "",
    "Send /expense for another.",
  ].filter(Boolean).join("\n"),
    saved?.id ? [[{ text: "↩️ Wrong — remove it", callback_data: `xundo:${saved.id}` }]] : undefined);

  return true;
}
