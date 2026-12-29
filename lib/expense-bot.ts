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
import { ALL_FIRMS, firmsOwnedBy } from "./firms";
import { subCategoriesFor } from "./expenses";
import { istToday } from "./ist";
import { rupees } from "./utils";

/**
 * The categories, each with the short words someone would actually type.
 * Nobody writes "Courier / Freight Charges" on a phone.
 */
const CATEGORIES: { name: string; short: string; words: string[] }[] = [
  { name: "Purchase", short: "Purchase", words: ["purchase", "buy", "stock", "goods"] },
  { name: "Packaging Material", short: "Packaging", words: ["packaging", "packing", "pack", "tape", "box"] },
  { name: "Courier / Freight Charges", short: "Courier", words: ["courier", "freight", "transport", "delivery"] },
  { name: "Fuel", short: "Fuel", words: ["fuel", "petrol", "diesel", "gas"] },
  { name: "Staff Salary & Expenses", short: "Staff & food", words: ["salary", "staff", "wages", "labour", "tea", "food"] },
  { name: "Maintenance & Repairs", short: "Repairs", words: ["maintenance", "repair", "service", "fix"] },
  { name: "Repayment", short: "Repayment", words: ["repayment", "loan", "emi", "repay"] },
  { name: "One Time Capital Cost", short: "Capital", words: ["capital", "asset", "machine", "furniture"] },
  { name: "Personal", short: "Personal", words: ["personal", "self"] },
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

/**
 * Breaking a line into fields, however it was typed.
 *
 * People use commas, dashes or nothing at all. The thousands comma in
 * "1,25,000" is removed first, or the amount splits in half; a dash between
 * two digits is left alone for the same reason. With no separator at all the
 * words themselves are the fields, which is how most people write it.
 */
function splitLine(text: string): string[] {
  const clean = text.replace(/(\d)[,](?=\d)/g, "$1").trim();
  // A dash is a field break too — plenty of people reach for it first — but
  // never one sitting between two digits, which is a range or part of a code.
  const BREAK = /[|;/]|,|(?<!\d)-|-(?!\d)/;
  if (BREAK.test(clean)) {
    return clean.split(new RegExp(BREAK, "g")).map((p) => p.trim()).filter((p, i, a) => p || i < a.length - 1);
  }

  // "450 courier Gati Traders cash" — amount, kind, then a name that may run
  // to several words, with the payment mode last if it is one.
  const words = clean.split(/\s+/).filter(Boolean);
  if (words.length <= 2) return words;
  const last = words[words.length - 1];
  const hasMode = Boolean(matchOne(MODES, last));
  const middle = words.slice(2, hasMode ? -1 : undefined).join(" ");
  return [words[0], words[1], middle, hasMode ? last : ""];
}

/** Buttons, two to a row, so nine categories stay readable on a phone. */
function pairs(items: string[], prefix: string) {
  const rows: { text: string; callback_data: string }[][] = [];
  for (let i = 0; i < items.length; i += 2) {
    rows.push(items.slice(i, i + 2).map((t, j) => ({ text: t, callback_data: `${prefix}:${i + j}` })));
  }
  return rows;
}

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

type Draft = {
  member: string; firm: string | null; step: string | null; kind: string | null;
  amount: number | null; paid_to: string | null;
};

const draftOf = async (member: string): Promise<Draft | null> => {
  const { data } = await db().from("expense_drafts")
    .select<Draft>("member,firm,step,kind,amount,paid_to").eq("member", member).maybeSingle();
  return data ?? null;
};

const put = (member: string, firm: string | null) =>
  db().from("expense_drafts").upsert({
    member, firm, step: "line", kind: "expense", updated_at: new Date().toISOString(),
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

  if (kind === "xcat") {
    const draft = await draftOf(member);
    if (!draft?.firm || draft.amount == null) return "Start again with /expense";
    const category = CATEGORIES[Number(rest)];
    if (!category) return "Try again.";

    const subs = subCategoriesFor(category.name);
    if (subs.length) {
      await db().from("expense_drafts").upsert({
        member, firm: draft.firm, step: "sub", amount: draft.amount,
        category: category.name, updated_at: new Date().toISOString(),
      });
      await sendMessage(chat, `<b>${esc(category.name)}</b> — who was it for?`,
        pairs([...subs], "xsub"));
      return "Chosen.";
    }

    await commit(member, chat, draft.firm, category.name, null,
      draft.amount, draft.paid_to ?? "", MODES[0].name);
    return "Saved.";
  }

  if (kind === "xsub") {
    const draft = await draftOf(member);
    const { data: full } = await db().from("expense_drafts")
      .select<{ category: string | null }>("category").eq("member", member).maybeSingle();
    if (!draft?.firm || draft.amount == null || !full?.category) return "Start again with /expense";
    const picked = subCategoriesFor(full.category)[Number(rest)];
    if (!picked) return "Try again.";
    await commit(member, chat, draft.firm, full.category, picked, draft.amount, "", MODES[0].name);
    return "Saved.";
  }

  if (kind === "xfirm") {
    const firm = firmsOwnedBy(member)[Number(rest)];
    if (!firm) return "Not your firm.";
    const existing = await draftOf(member);
    const forTransfer = existing?.kind === "transfer";
    await db().from("expense_drafts").upsert({
      member, firm, step: "line", kind: forTransfer ? "transfer" : "expense",
      updated_at: new Date().toISOString(),
    });
    await sendMessage(chat, forTransfer
      ? `${TRANSFER_HELP}\n\nYour firm: <b>${esc(firm)}</b>.`
      : `${HELP}\n\nBooking to <b>${esc(firm)}</b>.`);
    return "Now send the line.";
  }

  if (kind === "xtundo") {
    const { data: row } = await db().from("firm_transfers")
      .select<{ id: string; status: string; entered_by: string | null }>("id,status,entered_by")
      .eq("id", rest).maybeSingle();
    if (!row || row.entered_by !== member) return "Not yours.";
    if (row.status !== "Pending") return "Already decided — ask the owner.";
    await db().from("firm_transfers").delete().eq("id", rest);
    await sendMessage(chat, "Removed. Send /transfer to enter it again.");
    return "Removed.";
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
  if (draft.kind === "transfer") {
    await transferText(member, chat, draft.firm, text);
    return true;
  }

  // Several lines, several expenses. Someone catching up at the end of a day
  // writes them as a list, and splitting that into separate messages is work
  // the phone should be doing, not the person.
  const lines = text.split(/[\n\r]+/).map((l) => l.trim()).filter(Boolean);
  console.log(`telegram expense: ${lines.length} line(s), ${text.length} chars`);
  if (lines.length > 1) {
    for (const line of lines) {
      await oneExpense(member, chat, draft.firm, line);
      // Each line stands alone, so the draft has to come back for the next.
      await put(member, draft.firm);
    }
    await clearDraft(member);
    return true;
  }

  // Commas are easier to type on a phone than pipes, so both work. The
  // thousands comma in "2,500" goes first, or the amount splits in half and
  // the line reads as ₹2.
  await oneExpense(member, chat, draft.firm, text);
  return true;
}

/** One line: read it, and either file it or say what was unclear. */
async function oneExpense(member: string, chat: string, firm: string, text: string): Promise<void> {
  const parts = splitLine(text);
  const amount = Number((parts[0] ?? "").replace(/[^0-9.]/g, ""));

  if (!Number.isFinite(amount) || amount <= 0) {
    await sendMessage(chat, `That did not start with an amount.\n\n${HELP}`);
    return;
  }

  // The second field first, then any word in the line. Somebody writing
  // "535 miscellaneous for food staff sunday" has said what it was for — just
  // not in the slot the format asks for, and refusing that is pedantry.
  const category = matchOne(CATEGORIES, parts[1] ?? "")
    ?? parts.slice(1).join(" ").split(/\s+/).map((w) => matchOne(CATEGORIES, w)).find(Boolean)
    ?? null;

  if (!category) {
    // Repeating the instructions is what traps someone who has already read
    // them. Keep the amount, and offer the categories as buttons instead.
    await db().from("expense_drafts").upsert({
      member, firm, step: "category",
      amount, paid_to: parts.slice(2).filter(Boolean).join(" ") || null,
      updated_at: new Date().toISOString(),
    });
    await sendMessage(chat,
      parts[1]
        ? `<b>${rupees(amount)}</b> — I could not tell what <b>${esc(parts[1])}</b> is.\n\n👇 Tap the kind of spend:`
        : `<b>${rupees(amount)}</b>\n\n👇 Tap the kind of spend:`,
      pairs(CATEGORIES.map((c) => c.short), "xcat"));
    return;
  }

  const mode = matchOne(MODES, parts[3] ?? "") ?? MODES[0];
  const paidTo = (parts[2] ?? "").trim();

  // Personal spends are split by whom they were for. People write the name and
  // what it was for together — "pankaj beard" — so the name is looked for
  // among the words rather than matched against the whole part, and whatever
  // is left stands as the note. Demanding the name alone rejected entries that
  // said exactly who the spend was for.
  let subCategory: string | null = null;
  let note = paidTo;
  const subs = subCategoriesFor(category.name);

  if (subs.length) {
    const words = paidTo.split(/\s+/).filter(Boolean);
    const at = words.findIndex((w) => subs.some((s) => s.toLowerCase() === w.toLowerCase()));

    if (at >= 0) {
      subCategory = subs.find((s) => s.toLowerCase() === words[at]!.toLowerCase()) ?? null;
      note = words.filter((_, i) => i !== at).join(" ");
    } else {
      // No name among the words: a personal spend with none given is the
      // spender's own, and the words are what it was for. Filing it that way
      // beats refusing it — the read-back below shows what was saved, so a
      // wrong guess is visible and can be removed on the spot.
      subCategory = subs.find((s) => s.toLowerCase() === member.toLowerCase()) ?? null;
    }

    if (!subCategory) {
      await sendMessage(chat,
        `For <b>${esc(category.name)}</b>, name one of: <b>${esc(subs.join(", "))}</b>.\n\n` +
        `Like <code>${amount}, personal, ${esc(subs[0])}, cash</code>`);
      return;
    }
  }

  await commit(member, chat, firm, category.name, subCategory, amount, note, mode.name);

  // A second amount inside what was meant to be one entry: almost always two
  // expenses typed on one line, and the second has just been filed as part of
  // the first one's description.
  if (/(^|\s)\d[\d.,]*\s+\D/.test(note)) {
    await sendMessage(chat,
      "⚠️ There is another amount inside that one.\n\n" +
      "If that was a second expense, press <b>Wrong — remove it</b> above and send them " +
      "<b>one per line</b> — press Enter between them, or send two messages.");
  }
}

/**
 * Write the expense and read it back.
 *
 * The read-back is not politeness: a word like "service" can match a
 * category nobody meant, and this is the only moment the person who spent the
 * money is still looking.
 */
async function commit(
  member: string, chat: string, firm: string,
  category: string, subCategory: string | null,
  amount: number, paidTo: string, mode: string,
): Promise<void> {
  const { data: saved, error } = await db().from("expenses").insert({
    expense_date: istToday(),
    firm, category, sub_category: subCategory, amount,
    payment_mode: mode, paid_to: paidTo,
    status: "Pending", entered_by: member, source: "telegram",
  }).select("id").maybeSingle<{ id: string }>();

  if (error) {
    // The draft stays: the next message is almost certainly the same expense
    // again, and losing it means the person types everything twice — or, as
    // happened, has it filed as a note instead.
    await sendMessage(chat, `Could not save that: ${esc(error.message)}\n\nSend the line again.`);
    return;
  }

  await clearDraft(member);

  await sendMessage(chat, [
    "✅ <b>Recorded — waiting for approval</b>",
    "",
    `<b>${rupees(amount)}</b> · ${esc(mode)}`,
    `${esc(firm)} · ${esc(category)}${subCategory ? ` · ${esc(subCategory)}` : ""}`,
    paidTo ? `To: ${esc(paidTo)}` : null,
    "",
    "Send /expense for another.",
  ].filter(Boolean).join("\n"),
    saved?.id ? [[{ text: "↩️ Wrong — remove it", callback_data: `xundo:${saved.id}` }]] : undefined);
}


/* ------------------------------------------------------------------ *
 * Money between the firms
 *
 * Kept here beside the expense flow because it starts the same way — a
 * person, a phone, an amount — and differs only in where it lands.
 * ------------------------------------------------------------------ */

const TRANSFER_HELP = [
  "<b>Between the firms</b> — send it in one line:",
  "",
  "<code>amount, from or to, firm, what for</code>",
  "",
  "Like:",
  "<code>119200, from, Baghban, pot payment</code>",
  "<code>50000, to, Vrikshaa, returned</code>",
  "",
  "<i>from</i> means that firm paid in for yours. <i>to</i> means yours paid in for theirs.",
].join("\n");

export async function startTransfer(member: string, chat: string): Promise<void> {
  const firms = firmsOwnedBy(member);
  if (!firms.length) {
    await sendMessage(chat, "No firm is assigned to you, so transfers cannot be recorded from here.");
    return;
  }
  await db().from("expense_drafts").upsert({
    member, kind: "transfer", step: "line",
    firm: firms.length === 1 ? firms[0] : null,
    updated_at: new Date().toISOString(),
  });

  if (firms.length === 1) {
    await sendMessage(chat, `${TRANSFER_HELP}\n\nYour firm: <b>${esc(firms[0])}</b>.`);
    return;
  }
  await sendMessage(chat, "<b>Between the firms</b>\n\nWhich of your firms is this about?",
    firms.map((f, i) => [{ text: f, callback_data: `xfirm:${i}` }]));
}

/** The one line for a transfer. */
async function transferText(member: string, chat: string, firm: string, text: string): Promise<void> {
  const parts = splitLine(text);
  const amount = Number((parts[0] ?? "").replace(/[^0-9.]/g, ""));
  if (!Number.isFinite(amount) || amount <= 0) {
    await sendMessage(chat, `That did not start with an amount.\n\n${TRANSFER_HELP}`);
    return;
  }

  const word = (parts[1] ?? "").toLowerCase();
  const incoming = word.startsWith("from") || word.startsWith("rec") || word.startsWith("in");
  const outgoing = word.startsWith("to") || word.startsWith("sent") || word.startsWith("paid") || word.startsWith("out");
  if (!incoming && !outgoing) {
    await sendMessage(chat, `Say <b>from</b> or <b>to</b> after the amount.\n\n${TRANSFER_HELP}`);
    return;
  }

  // The other firm, by any part of its name — nobody types the shop's full
  // registered name on a phone.
  const typed = (parts[2] ?? "").trim().toLowerCase();
  const other = ALL_FIRMS.find((f) => f.toLowerCase() === typed)
    ?? ALL_FIRMS.find((f) => typed && f.toLowerCase().includes(typed));
  if (!other || other === firm) {
    await sendMessage(chat, typed
      ? `I could not tell which firm <b>${esc(parts[2] ?? "")}</b> is.\n\nOne of: <b>${esc(ALL_FIRMS.filter((f) => f !== firm).join(", "))}</b>`
      : `Which firm?\n\n${TRANSFER_HELP}`);
    return;
  }

  const { data: saved, error } = await db().from("firm_transfers").insert({
    transfer_date: istToday(),
    from_firm: incoming ? other : firm,
    to_firm: incoming ? firm : other,
    amount,
    note: (parts[3] ?? "").trim(),
    status: "Pending", entered_by: member, source: "telegram",
  }).select("id").maybeSingle<{ id: string }>();

  if (error) {
    await sendMessage(chat, `Could not save that: ${esc(error.message)}\n\nSend the line again.`);
    return;
  }

  await clearDraft(member);

  await sendMessage(chat, [
    "✅ <b>Recorded — waiting for approval</b>",
    "",
    `<b>${rupees(amount)}</b>`,
    incoming ? `${esc(other)} → ${esc(firm)}` : `${esc(firm)} → ${esc(other)}`,
    (parts[3] ?? "").trim() ? `For: ${esc(parts[3])}` : null,
    "",
    "This is not an expense. If the money was then paid out, record that with /expense.",
  ].filter(Boolean).join("\n"),
    saved?.id ? [[{ text: "↩️ Wrong — remove it", callback_data: `xtundo:${saved.id}` }]] : undefined);
}
