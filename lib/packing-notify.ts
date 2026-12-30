/**
 * Today's packing list, sent to whoever packs that category.
 *
 * The list already exists on the Reports screen, split by marketplace. What it
 * does not do is reach the person who has to act on it: each packer owns a
 * category and had to open the dashboard, pick the day, pick their category and
 * read past four others. So the same figures are pushed, cut to one person's
 * categories, as soon as the day's orders land.
 *
 * Drive is synced twice a day, around 10 and around 12. The second send must
 * not repeat the first, or a packer reads a list holding work already done and
 * either wastes time checking or packs it twice. So what has been sent is
 * recorded, and each send carries only what is new since.
 */
import { createClient } from "./supabase/server";
import { readOrdersForReport, readActiveState, readAll } from "./orders";
import { masterResolver, type Mapping } from "./sku";
import { payload } from "./rows";
import { db } from "./db-facade";
import { dispatchDateFromPath } from "./ist";
import { chatIdFor } from "./task-notify";
import { esc, sendMessage } from "./telegram";

/**
 * Who packs what.
 *
 * Chemicals and Misc are deliberately absent: nobody has been named for them,
 * and guessing an owner would send one person another person's work. Their
 * lines are reported back to the caller instead, so they are visibly unsent
 * rather than quietly dropped — and because nothing is recorded as sent for
 * them, they go out in full the moment an owner is set.
 */
export const PACKING_OWNERS: Record<string, string> = {
  Irrigation: "Komal",
  Tools: "Manasvi",
  Media: "Badal",
  Plants: "Meghana",
  Seeds: "Naitry",
};

/** Flipkart and Meesho first, because those are the two that get packed. */
const platformOrder = (name: string) =>
  name === "Flipkart" ? 0 : name === "Meesho" ? 1 : name === "Amazon" ? 2 : 3;

type Parcel = { id: string; category: string; platform: string; master: string; qty: number };
type Line = {
  category: string; platform: string; master: string; qty: number;
  /** How many parcels hold 1 unit, how many hold 2, and so on. */
  packs: Map<number, number>;
};

/** The day's live parcels, one entry each, with the order id that carries it. */
export async function packingParcels(day: string): Promise<Parcel[]> {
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

  const out: Parcel[] = [];
  for (const o of orders) {
    // A cancelled or returned order is not packed, so it is not on the list.
    if (active.excluded.has(o.id) || active.returnedOrderIds.has(o.id)) continue;
    // The dispatch date comes from the Drive folder, never from the order row.
    if (dispatchDateFromPath(o.drive_path) !== day) continue;

    out.push({
      id: o.id,
      category: categoryOf.get(toMaster(o.sku) ?? "") || "Uncategorized",
      platform: o.marketplace ?? "Other",
      master: toMaster(o.sku) ?? o.sku ?? "Unmapped",
      qty: Number(o.quantity ?? 0),
    });
  }
  return out;
}

/** Parcels folded into one line per Master SKU, per marketplace. */
function fold(parcels: Parcel[]): Line[] {
  const map = new Map<string, Line>();
  for (const p of parcels) {
    const key = `${p.category}|${p.platform}|${p.master}`;
    const e = map.get(key)
      ?? { category: p.category, platform: p.platform, master: p.master, qty: 0, packs: new Map<number, number>() };
    e.qty += p.qty;
    const n = Math.max(1, Math.round(p.qty));
    e.packs.set(n, (e.packs.get(n) ?? 0) + 1);
    map.set(key, e);
  }
  return [...map.values()];
}

/** One person's message: their categories, each split by marketplace. */
export function packingMessage(day: string, lines: Line[], update: boolean): string {
  const out: string[] = [
    update
      ? `<b>Packing list update \u2014 ${esc(day)}</b>\nNew orders since the last list.`
      : `<b>Packing list \u2014 ${esc(day)}</b>`,
  ];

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
      for (const r of rows) {
        out.push(`${esc(r.master)} \u2014 <b>${r.qty}</b>`);

        /*
         * A unit total alone misleads whoever is picking: 97 units of a pot
         * reads as 97 parcels, but three of those parcels hold two pots each,
         * so only 94 bags are needed and three must be packed differently.
         * The split is spelled out — but only where there is one, since on
         * most lines every parcel holds a single unit and the extra line
         * would be noise.
         */
        if ([...r.packs.keys()].some((q) => q > 1)) {
          const parcels = [...r.packs.values()].reduce((a, b) => a + b, 0);
          const split = [...r.packs.entries()]
            .sort((a, b) => a[0] - b[0])
            .map(([q, n]) => `${n} \u00d7 ${q}`)
            .join(", ");
          out.push(`<i>${parcels} parcels: ${split}</i>`);
        }
      }
    }
  }

  return out.join("\n");
}

/**
 * Send each packer whatever of theirs has not been sent yet.
 *
 * Returns what went and what could not, so the caller can say so instead of
 * reporting a clean run over a list nobody received.
 */
export async function pushPackingLists(day: string): Promise<{
  sent: string[]; noChat: string[]; unassigned: string[]; nothingNew: boolean;
}> {
  const parcels = await packingParcels(day);

  const { data: already } = await db().from("packing_sent_orders")
    .select<{ order_id: string }[]>("order_id").eq("day", day);
  const done = new Set((already ?? []).map((r) => r.order_id));

  const fresh = parcels.filter((p) => !done.has(p.id));

  const sent: string[] = [];
  const noChat: string[] = [];
  const unassigned = [...new Set(fresh.map((p) => p.category))]
    .filter((c) => !PACKING_OWNERS[c]).sort();

  const owners = [...new Set(Object.values(PACKING_OWNERS))].sort();
  for (const owner of owners) {
    const categories = Object.keys(PACKING_OWNERS).filter((c) => PACKING_OWNERS[c] === owner);
    const mine = fresh.filter((p) => categories.includes(p.category));
    // Nothing new of theirs: no message, rather than an empty one.
    if (!mine.length) continue;

    const chat = await chatIdFor(owner);
    // Not linked yet, so nothing is marked sent either — they get the full
    // list the first time they are reachable.
    if (!chat) { noChat.push(owner); continue; }

    // An update only if something of theirs went out earlier today.
    const earlier = parcels.some((p) => categories.includes(p.category) && done.has(p.id));
    await sendMessage(chat, packingMessage(day, fold(mine), earlier));

    await db().from("packing_sent_orders").upsert(payload(
      mine.map((p) => ({ order_id: p.id, day, member: owner })),
    ), payload({ onConflict: "order_id" }));
    sent.push(owner);
  }

  return { sent, noChat, unassigned, nothingNew: !fresh.length };
}
