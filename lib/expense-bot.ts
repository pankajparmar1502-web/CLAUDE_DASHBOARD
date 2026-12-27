/**
 * Logging an expense from a phone.
 *
 * The money is spent in the shop, in the market, at the courier's counter —
 * not at a desk. Asked for one thing at a time, an expense takes about twenty
 * seconds to record where it happens, which is the only moment anyone
 * actually remembers the amount and who it went to.
 *
 * Nothing recorded this way counts until the firm's owner approves it. That
 * is the whole point of the exercise: the person who spent and the person who
 * answers for the money are not always the same.
 */
import { db } from "./db-facade";
import { esc, sendMessage } from "./telegram";
import { firmsOwnedBy } from "./firms";
import { subCategoriesFor } from "./expenses";
import { istToday } from "./ist";
import { rupees } from "./utils";

export const EXPENSE_CATEGORIES = [
  "Purchase", "Packaging Material", "Courier / Freight Charges", "Fuel",
  "Staff Salary & Expenses", "Maintenance & Repairs", "Repayment",
  "One Time Capital Cost", "Personal",
];

export const EXPENSE_MODES = ["Cash", "UPI / GPay / PhonePe", "NEFT", "Debit/Credit Card", "Cheque", "Other"];

type Draft = {
  member: string; step: string; firm: string | null; category: string | null;
  sub_category: string | null; amount: number | null; paid_to: string | null;
};

const draftOf = async (member: string): Promise<Draft | null> => {
  const { data } = await db().from("expense_drafts")
    .select<Draft>("member,step,firm,category,sub_category,amount,paid_to")
    .eq("member", member).maybeSingle();
  return data ?? null;
};

const put = (member: string, patch: Partial<Draft>) =>
  db().from("expense_drafts").upsert({ member, updated_at: new Date().toISOString(), ...patch });

export const clearDraft = (member: string) =>
  db().from("expense_drafts").delete().eq("member", member);

/** Buttons, two to a row, so nine categories stay readable on a phone. */
const pairs = (items: string[], prefix: string) => {
  const rows: { text: string; callback_data: string }[][] = [];
  for (let i = 0; i < items.length; i += 2) {
    rows.push(items.slice(i, i + 2).map((t, j) => ({
      text: t, callback_data: `${prefix}:${i + j}`,
    })));
  }
  return rows;
};

/** Start, or restart, an entry. */
export async function startExpense(member: string, chat: string): Promise<void> {
  const firms = firmsOwnedBy(member);
  if (!firms.length) {
    await sendMessage(chat, "No firm is assigned to you, so expenses cannot be booked from here.");
    return;
  }

  if (firms.length === 1) {
    await put(member, { step: "category", firm: firms[0], category: null, sub_category: null, amount: null, paid_to: null });
    await askCategory(chat, firms[0]);
    return;
  }

  await put(member, { step: "firm", firm: null, category: null, sub_category: null, amount: null, paid_to: null });
  await sendMessage(chat, "<b>New expense</b>\n\nWhich firm paid?", pairs(firms, "xfirm"));
}

const askCategory = (chat: string, firm: string) =>
  sendMessage(chat, `<b>New expense</b> · ${esc(firm)}\n\nWhat kind of spend?`,
    pairs(EXPENSE_CATEGORIES, "xcat"));

/**
 * A button press. Returns a short line for the toast on the phone.
 */
export async function expenseButton(member: string, chat: string, data: string): Promise<string> {
  const [kind, indexText] = data.split(":");
  const index = Number(indexText);
  const draft = await draftOf(member);
  if (!draft) return "Start again with /expense";

  if (kind === "xfirm") {
    const firm = firmsOwnedBy(member)[index];
    if (!firm) return "Not your firm.";
    await put(member, { step: "category", firm });
    await askCategory(chat, firm);
    return "Firm chosen.";
  }

  if (kind === "xcat") {
    const category = EXPENSE_CATEGORIES[index];
    if (!category) return "Try again.";
    const subs = subCategoriesFor(category);
    if (subs.length) {
      await put(member, { step: "sub", category });
      await sendMessage(chat, `<b>${esc(category)}</b>\n\nWho was it for?`, pairs([...subs], "xsub"));
      return "Chosen.";
    }
    await put(member, { step: "amount", category, sub_category: null });
    await sendMessage(chat, `<b>${esc(category)}</b>\n\nHow much? Just the number.`);
    return "Chosen.";
  }

  if (kind === "xsub") {
    const subs = subCategoriesFor(draft.category ?? "");
    const picked = subs[index];
    if (!picked) return "Try again.";
    await put(member, { step: "amount", sub_category: picked });
    await sendMessage(chat, `<b>${esc(picked)}</b>\n\nHow much? Just the number.`);
    return "Chosen.";
  }

  if (kind === "xmode") {
    const mode = EXPENSE_MODES[index];
    if (!mode) return "Try again.";
    await save(member, chat, draft, mode);
    return "Saved.";
  }

  return "";
}

/** A typed answer: the amount, then who it went to. */
export async function expenseText(member: string, chat: string, text: string): Promise<boolean> {
  const draft = await draftOf(member);
  if (!draft) return false;

  if (draft.step === "amount") {
    const amount = Number(text.replace(/[^0-9.]/g, ""));
    if (!Number.isFinite(amount) || amount <= 0) {
      await sendMessage(chat, "That is not an amount. Send a number like 450 or 1250.50");
      return true;
    }
    await put(member, { step: "paid_to", amount });
    await sendMessage(chat, `<b>${rupees(amount)}</b>\n\nWho was it paid to, or what for? Send <b>-</b> to skip.`);
    return true;
  }

  if (draft.step === "paid_to") {
    await put(member, { step: "mode", paid_to: text === "-" ? "" : text });
    await sendMessage(chat, "How was it paid?", pairs(EXPENSE_MODES, "xmode"));
    return true;
  }

  return false;
}

async function save(member: string, chat: string, draft: Draft, mode: string): Promise<void> {
  const d = db();
  const { error } = await d.from("expenses").insert({
    expense_date: istToday(),
    firm: draft.firm,
    category: draft.category,
    sub_category: draft.sub_category,
    amount: draft.amount,
    payment_mode: mode,
    paid_to: draft.paid_to ?? "",
    status: "Pending",
    entered_by: member,
    source: "telegram",
  });
  await clearDraft(member);

  if (error) {
    await sendMessage(chat, `Could not save that: ${esc(error.message)}`);
    return;
  }

  await sendMessage(chat, [
    "✅ <b>Recorded — waiting for approval</b>",
    "",
    `${esc(draft.firm ?? "")} · ${esc(draft.category ?? "")}${draft.sub_category ? ` · ${esc(draft.sub_category)}` : ""}`,
    `<b>${rupees(draft.amount ?? 0)}</b> · ${esc(mode)}`,
    draft.paid_to ? `To: ${esc(draft.paid_to)}` : null,
    "",
    "Send /expense to record another.",
  ].filter(Boolean).join("\n"));
}
