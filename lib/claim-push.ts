/**
 * Sending newly found fee claims to whoever handles them.
 *
 * Run after a settlement file lands, which is the only time these change. A
 * claim already written into support_tickets is skipped: the morning round
 * chases those, and sending both would be the same work asked for twice.
 */
import { db } from "./db-facade";
import { CLAIM_WINDOW_DAYS, sinceDays } from "./ist";
import { buildFeeClaims, type ChargedLine } from "./fee-claims";
import type { RateSlab } from "./reverse-shipping";
import { esc, sendMessage, telegramReady } from "./telegram";
import { TICKET_OWNERS } from "./team";
import { rupees } from "./utils";

/** The chats of everyone who owns a kind of claim. */
async function ownerChats(): Promise<Map<string, string>> {
  const { data } = await db().from("team_members")
    .select<{ name: string; telegram_chat_id: string | null }[]>("name,telegram_chat_id");
  return new Map((data ?? [])
    .filter((m) => m.telegram_chat_id)
    .map((m) => [m.name, m.telegram_chat_id as string]));
}

/**
 * Find every claim the rate cards support, and send the ones nobody has
 * recorded yet. Returns how many went out.
 */
export async function pushFeeClaims(): Promise<number> {
  if (!telegramReady()) return 0;

  const d = db();

  /**
   * A page at a time until the table runs out. PostgREST caps a response at
   * 1,000 rows however large a range is asked for, so the page size is that
   * cap rather than a number of our own choosing.
   */
  async function allSince<T>(table: string, columns: string, from: string): Promise<T[]> {
    const out: T[] = [];
    for (let page = 0; ; page += 1000) {
      const { data } = await d.from(table).select<T[]>(columns)
        .gte("payment_date", from).order("id").range(page, page + 999);
      const rows = data ?? [];
      out.push(...rows);
      if (rows.length < 1000) return out;
    }
  }

  async function all<T>(table: string, columns: string, order = "id"): Promise<T[]> {
    const out: T[] = [];
    for (let from = 0; ; from += 1000) {
      const { data } = await d.from(table).select<T[]>(columns)
        .order(order).range(from, from + 999);
      const rows = data ?? [];
      out.push(...rows);
      if (rows.length < 1000) return out;
    }
  }

  const [charged, cards, masters, mappings, raised] = await Promise.all([
    // Same window as the screen: a claim older than this cannot be raised,
    // and this runs after every settlement import.
    allSince("settlement_lines",
      "id,platform,firm,ref,sku,payment_date,return_charges,sale,commission,fixed_fee,return_type,sub_category,order_id,dead_weight,volumetric_weight,shipping_zone,quantity",
      sinceDays(CLAIM_WINDOW_DAYS)) as Promise<(ChargedLine & { id: string })[]>,
    all<RateSlab>("shipping_rate_cards",
      "platform,sub_category,category,fee_type,percent,weight_from,weight_to,value_from,value_to,zone,base_rate,extra_rate,extra_step", "platform"),
    all<{ code: string; category: string }>("master_skus", "code,category", "code"),
    all<{ raw_sku: string; master_code: string }>("sku_mappings", "raw_sku,master_code", "raw_sku"),
    all<{ order_number: string | null; claim_key: string | null }>("support_tickets", "order_number,claim_key"),
  ]);

  const done = new Set((raised ?? []).map((t) => `${t.order_number ?? ""}|${t.claim_key ?? ""}`));
  const fresh = buildFeeClaims({ charged, cards, masters, mappings })
    .filter((t) => !done.has(`${t.ref}|${t.claimKey}`));
  if (!fresh.length) return 0;

  const chats = await ownerChats();
  let sent = 0;

  // One message a claim kind, not one a row: thirty separate messages about
  // the same overcharge is how a useful alert turns into noise.
  const groups = new Map<string, typeof fresh>();
  for (const t of fresh) groups.set(t.fee, [...(groups.get(t.fee) ?? []), t]);

  for (const [fee, list] of groups) {
    const chat = chats.get(TICKET_OWNERS[fee] ?? "");
    if (!chat) continue;

    const total = list.reduce((s, t) => s + (t.excess ?? 0), 0);
    await sendMessage(chat, [
      `<b>${list.length} new ${esc(fee.toLowerCase())} claim${list.length === 1 ? "" : "s"}</b>`,
      total ? `Worth about ${rupees(total)}` : null,
      "",
      ...list.slice(0, 8).map((t) => `• <code>${esc(t.ref)}</code> — ${rupees(t.excess ?? 0)}`),
      list.length > 8 ? `…and ${list.length - 8} more` : null,
      "",
      "Open Team Breakdown to raise them together as one ticket.",
    ].filter(Boolean).join("\n"));
    sent += list.length;
  }

  return sent;
}
