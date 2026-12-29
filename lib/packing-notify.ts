/**
 * Today's packing list, sent to whoever packs that category.
 *
 * The list already exists on the Reports screen, split by marketplace. What it
 * does not do is reach the person who has to act on it: each packer owns a
 * category and had to open the dashboard, pick the day, pick their category and
 * read past four others. So the same figures are pushed, cut to one person's
 * categories, as soon as the day's orders land.
 */
import { createClient } from "./supabase/server";
import { readOrdersForReport, readActiveState, readAll } from "./orders";
import { masterResolver, type Mapping } from "./sku";
import { dispatchDateFromPath } from "./ist";
import { chatIdFor } from "./task-notify";
import { esc, sendMessage } from "./telegram";

/**
 * Who packs what.
 *
 * Chemicals and Misc are deliberately absent: nobody has been named for them,
 * and guessing an owner would send one person another person's work. Their
 * lines are reported back to the caller instead, so they are visibly unsent
 * rather than quietly dropped.
 */
export const PACKING_OWNERS: Record<string, string> = {
  Irrigation: "Komal",
  Tools: "Manasvi",
  Media: "Badal",
  Plants: "Meghana",
  Seeds: "Manasvi",
};

/** Flipkart and Meesho first, because those are the two that get packed. */
const platformOrder = (name: string) =>
  name === "Flipkart" ? 0 : name === "Meesho" ? 1 : name === "Amazon" ? 2 : 3;

type Line = { category: string; platform: string; master: string; qty: number; orders: number };

/** The day's live parcels, as Master SKU totals per category and marketplace. */
export async function packingLines(day: string): Promise<Line[]> {
  const supabase = await createClient();
  const orders = await readOrdersForReport(day, day);
  if (!orders.length) return [];

  const [active, mappings, masters] = await Promise.all([
    readActiveState(orders.map((o) => o.id)),
    readAll<Mapping>((a, b) => supabase.from("sku_mappings")
      .select("raw_sku,master_code,flipkart_mapping").order("raw_sku").range(a, b)),
    readAll<{ code: string; category: string | null }>((a, b) => supabase.from("master_skus")
      .select("code,category").order("code").range(a, b)),
  ]);

  const toMaster = masterResolver(mappings, masters.map((m) => m.code));
  const categoryOf = new Map(masters.map((m) => [m.code, (m.category ?? "").trim()]));

  const map = new Map<string, Line>();
  for (const o of orders) {
    // A cancelled or returned order is not packed, so it is not on the list.
    if (active.excluded.has(o.id) || active.returnedOrderIds.has(o.id)) continue;
    // The dispatch date comes from the Drive folder, never from the order row.
    if (dispatchDateFromPath(o.drive_path) !== day) continue;

    const master = toMaster(o.sku) ?? o.sku ?? "Unmapped";
    const category = categoryOf.get(toMaster(o.sku) ?? "") || "Uncategorized";
    const platform = o.marketplace ?? "Other";

    const key = `${category}|${platform}|${master}`;
    const e = map.get(key) ?? { category, platform, master, qty: 0, orders: 0 };
    e.qty += Number(o.quantity ?? 0);
    e.orders++;
    map.set(key, e);
  }

  return [...map.values()];
}

/** One person's message: their categories, each split by marketplace. */
export function packingMessage(day: string, lines: Line[]): string {
  const out: string[] = [`<b>Packing list \u2014 ${esc(day)}</b>`];

  const categories = [...new Set(lines.map((l) => l.category))].sort();
  for (const category of categories) {
    const mine = lines.filter((l) => l.category === category);
    const units = mine.reduce((n, l) => n + l.qty, 0);
    out.push("", `<b>${esc(category)}</b> \u2014 ${units} units`);

    const platforms = [...new Set(mine.map((l) => l.platform))]
      .sort((a, b) => platformOrder(a) - platformOrder(b) || a.localeCompare(b));

    for (const platform of platforms) {
      const rows = mine.filter((l) => l.platform === platform)
        .sort((a, b) => b.qty - a.qty || a.master.localeCompare(b.master));
      out.push("", `<i>${esc(platform)}</i>`);
      for (const r of rows) out.push(`${esc(r.master)} \u2014 <b>${r.qty}</b>`);
    }
  }

  return out.join("\n");
}

/**
 * Send each packer their part of the day's list.
 *
 * Returns what was sent and what could not be, so the sync that calls this can
 * say so instead of reporting a clean run over a list nobody received.
 */
export async function pushPackingLists(day: string): Promise<{
  sent: string[]; noChat: string[]; unassigned: string[];
}> {
  const lines = await packingLines(day);
  const sent: string[] = [];
  const noChat: string[] = [];

  const unassigned = [...new Set(lines.map((l) => l.category))]
    .filter((c) => !PACKING_OWNERS[c]).sort();

  const owners = [...new Set(Object.values(PACKING_OWNERS))].sort();
  for (const owner of owners) {
    const categories = Object.keys(PACKING_OWNERS).filter((c) => PACKING_OWNERS[c] === owner);
    const mine = lines.filter((l) => categories.includes(l.category));
    // Nothing of theirs went out today: no message, rather than an empty one.
    if (!mine.length) continue;

    const chat = await chatIdFor(owner);
    if (!chat) { noChat.push(owner); continue; }

    await sendMessage(chat, packingMessage(day, mine));
    sent.push(owner);
  }

  return { sent, noChat, unassigned };
}
