import { requireStaff } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { readAll } from "@/lib/orders";
import { masterResolver } from "@/lib/sku";
import { checkCharge, billableWeight, describeSlab, type RateSlab } from "@/lib/reverse-shipping";
import { rupees } from "@/lib/utils";
import { prettyDay } from "@/lib/ist";
import { PageHeader } from "@/components/page-header";
import { TeamBreakdownView, type ResponsibilityRow } from "./team-view";
import { TicketsCard, type TicketRow } from "./tickets-card";

export const dynamic = "force-dynamic";

type ChargedLine = {
  id: string; platform: string | null; firm: string | null;
  ref: string | null; sku: string | null; payment_date: string | null;
  return_charges: number | null; sale: number | null;
  dead_weight: number | null; volumetric_weight: number | null; shipping_zone: string | null;
};

export default async function TeamBreakdownPage() {
  await requireStaff();
  const supabase = await createClient();

  const [rows, charged, cards, masters, mappings] = await Promise.all([
    readAll<ResponsibilityRow>((a, b) =>
      supabase.from("team_responsibilities")
        .select("id,member,title,description,minutes,frequency")
        .order("member").order("sort_order").order("title").range(a, b)),
    readAll<ChargedLine>((a, b) =>
      supabase.from("settlement_lines")
        .select("id,platform,firm,ref,sku,payment_date,return_charges,sale,dead_weight,volumetric_weight,shipping_zone")
        .not("return_charges", "is", null).neq("return_charges", 0)
        .not("shipping_zone", "is", null)
        .order("id").range(a, b)),
    readAll<RateSlab>((a, b) =>
      supabase.from("shipping_rate_cards")
        .select("platform,category,weight_from,weight_to,value_from,value_to,zone,base_rate,extra_rate,extra_step")
        .order("platform").order("category").order("weight_from").range(a, b)),
    readAll<{ code: string; category: string }>((a, b) =>
      supabase.from("master_skus").select("code,category").order("code").range(a, b)),
    readAll<{ raw_sku: string; master_code: string }>((a, b) =>
      supabase.from("sku_mappings").select("raw_sku,master_code").order("raw_sku").range(a, b)),
  ]);

  /**
   * Overcharged returns, one ticket each.
   *
   * A charge is only questioned where the rate card can speak to it: the
   * category must have a card saved, and the file must have reported the
   * weight and the zone. Anything else is left alone rather than guessed at,
   * because a ticket raised on a guess costs more goodwill than it recovers.
   */
  const toMaster = masterResolver(mappings, masters.map((m) => m.code));
  const categoryOf = new Map(masters.map((m) => [m.code, m.category]));
  const byCategory = new Map<string, RateSlab[]>();
  for (const c of cards) {
    const key = `${c.platform.toLowerCase()}|${c.category.toLowerCase()}`;
    byCategory.set(key, [...(byCategory.get(key) ?? []), c]);
  }

  const tickets: TicketRow[] = [];
  for (const l of charged) {
    const master = toMaster(l.sku);
    const category = master ? categoryOf.get(master) ?? "" : "";
    const slabs = byCategory.get(`${(l.platform ?? "").toLowerCase()}|${category.toLowerCase()}`);
    if (!slabs?.length) continue;

    const weight = billableWeight(l.dead_weight, l.volumetric_weight);
    if (!weight) continue;

    const verdict = checkCharge(slabs, {
      weight,
      value: Math.abs(Number(l.sale ?? 0)),
      zone: l.shipping_zone ?? "",
      charged: Math.abs(Number(l.return_charges ?? 0)),
    });
    if (!verdict || verdict.excess <= 1) continue;

    const day = l.payment_date?.slice(0, 10) ?? "";
    const account = `${l.firm ?? "Unassigned"} · ${l.platform ?? "Unknown"}`;
    tickets.push({
      key: l.id,
      platform: l.platform ?? "", firm: l.firm ?? "", account,
      ref: l.ref ?? "", sku: l.sku ?? "", day,
      weight, zone: l.shipping_zone ?? "", value: Math.abs(Number(l.sale ?? 0)),
      charged: verdict.charged, expected: verdict.expected, excess: verdict.excess,
      slab: describeSlab(verdict.slab), category,
      title: `Reverse shipping overcharged on order ${l.ref} — ${rupees(verdict.excess)} above the ${category} rate card`,
      body: [
        `Order item ID: ${l.ref}`,
        `SKU: ${l.sku ?? "—"}  |  Category: ${category}`,
        `Settled on: ${day ? prettyDay(day) : "—"}  |  Seller account: ${account}`,
        "",
        `Shipment weight: ${weight} kg (dead ${l.dead_weight ?? 0} kg, volumetric ${l.volumetric_weight ?? 0} kg)`,
        `Order item value: ${rupees(Math.abs(Number(l.sale ?? 0)))}`,
        `Shipping zone: ${l.shipping_zone}`,
        "",
        `Published rate for this slab (${describeSlab(verdict.slab)}): ${rupees(verdict.expected)}`,
        `Reverse shipping fee charged: ${rupees(verdict.charged)}`,
        `Difference: ${rupees(verdict.excess)}`,
        "",
        "The reverse shipping fee charged on this return is above the rate published",
        `for ${category} at this weight, order value and zone. Please review the charge`,
        "and credit the difference to the next settlement.",
      ].join("\n"),
    });
  }
  tickets.sort((a, b) => b.excess - a.excess);

  return (
    <>
      <PageHeader
        title="Team Breakdown"
        subtitle="Who is responsible for what, how long one round takes and how often it comes round."
      />
      <TicketsCard rows={tickets} />
      <TeamBreakdownView rows={rows} />
    </>
  );
}
