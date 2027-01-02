import { requireStaff } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { readAll, readAllByKey } from "@/lib/orders";
import { buildFeeClaims, type ChargedLine } from "@/lib/fee-claims";
import { checkCharge, billableWeight, describeSlab, describeBand, valueBandFee, type RateSlab } from "@/lib/reverse-shipping";
import { rupees } from "@/lib/utils";
import { CLAIM_WINDOW_DAYS, prettyDay, dispatchDateFromPath, sinceDays } from "@/lib/ist";
import { CLAIMABLE_CONDITIONS } from "../reports/mark-options";
import { PageHeader } from "@/components/page-header";
import { TeamBreakdownView, type ResponsibilityRow } from "./team-view";
import { TicketsCard, type TicketRow, type RaisedTicket } from "./tickets-card";
import { TasksCard, type TaskRow, type TaskUpdateRow } from "./tasks-card";
import { NotesCard, type DailyNote } from "./notes-card";
import { WorkloadCard } from "./workload-card";
import { riskIssue } from "../dashboard/risk-issue";

export const dynamic = "force-dynamic";

export default async function TeamBreakdownPage() {
  await requireStaff();
  const supabase = await createClient();

  const [rows, charged, cards, masters, mappings, tasks, taskUpdates, dailyNotes, members, raisedRows] = await Promise.all([
    readAll<ResponsibilityRow>((a, b) =>
      supabase.from("team_responsibilities")
        .select("id,member,title,description,minutes,frequency")
        .order("member").order("sort_order").order("title").range(a, b)),
    // Walking the primary key, not counting past rows: an offset read of the
    // thirty-fifth page of this table is a scan of everything before it, and
    // that alone was most of the wait on this screen.
    readAllByKey<ChargedLine & { id: string }>((after, limit) =>
      supabase.from("settlement_lines")
        .select("id,platform,firm,ref,sku,payment_date,return_charges,sale,commission,fixed_fee,return_type,sub_category,order_id,dead_weight,volumetric_weight,shipping_zone,quantity")
        .eq("kind", "order").gt("sale", 0)
        // Only as far back as a claim can still be raised. Reading all of
        // history on every load was most of this project's bandwidth, and the
        // older lines could not be acted on anyway.
        .gte("payment_date", sinceDays(CLAIM_WINDOW_DAYS))
        .gt("id", after).order("id").limit(limit)),
    readAll<RateSlab>((a, b) =>
      supabase.from("shipping_rate_cards")
        .select("platform,sub_category,category,fee_type,percent,weight_from,weight_to,value_from,value_to,zone,base_rate,extra_rate,extra_step")
        .order("platform").order("category").order("weight_from").range(a, b)),
    readAll<{ code: string; category: string }>((a, b) =>
      supabase.from("master_skus").select("code,category").order("code").range(a, b)),
    readAll<{ raw_sku: string; master_code: string }>((a, b) =>
      supabase.from("sku_mappings").select("raw_sku,master_code").order("raw_sku").range(a, b)),
    readAll<TaskRow>((a, b) =>
      supabase.from("tasks")
        .select("id,title,assigned_to,priority,status,due_date,notes,created_at,completed_at")
        .order("created_at", { ascending: false }).range(a, b)),
    readAll<TaskUpdateRow>((a, b) =>
      supabase.from("task_updates")
        .select("id,task_id,note,created_at").order("created_at").range(a, b)),
    readAll<DailyNote>((a, b) =>
      supabase.from("daily_notes")
        .select("id,member,work_date,note,created_at")
        .order("work_date", { ascending: false }).order("created_at").range(a, b)),
    readAll<{ name: string; phone: string | null }>((a, b) =>
      supabase.from("team_members").select("name,phone").order("name").range(a, b)),
    readAllByKey<RaisedTicket & { order_number: string | null; issue: string | null; claim_key: string | null; ticket_kind: string | null }>((after, limit) =>
      supabase.from("support_tickets")
        .select("id,order_number,issue,claim_key,ticket_kind,ticket_id,status,ticket_date,followed_up_at,followup_count")
        .gt("id", after).order("id").limit(limit)),
  ]);

  // What has already been raised, so the card shows it as done rather than
  // offering it again.
  // A fee ticket is recognised by the order and the claim; a flagged order gets
  // one ticket whatever the reason, so the order alone finds it.
  // Keyed on the claim, not the wording: one ticket now carries many orders,
  // so its title names the batch rather than any single order.
  const byFee = new Map(raisedRows
    .filter((t) => t.ticket_kind !== "SUSPICIOUS")
    .map((t) => [`${t.order_number ?? ""}|${t.claim_key ?? t.issue ?? ""}`, t]));
  const byOrder = new Map(raisedRows
    .filter((t) => t.ticket_kind === "SUSPICIOUS")
    .map((t) => [t.order_number ?? "", t]));
  const asRaised = (t: RaisedTicket | undefined): RaisedTicket | null => t
    ? {
        id: t.id, ticket_id: t.ticket_id, status: t.status,
        ticket_date: t.ticket_date, followed_up_at: t.followed_up_at,
        followup_count: t.followup_count ?? 0,
      }
    : null;

  // Only a real ten-digit number can open a chat; the rest are blank in the
  // roster, and those tasks are copied and pasted instead.
  const phones = Object.fromEntries(members
    .filter((m) => (m.phone ?? "").replace(/\D/g, "").length >= 10)
    .map((m) => [m.name, (m.phone ?? "").replace(/\D/g, "")]));

  const tickets: TicketRow[] = buildFeeClaims({ charged, cards, masters, mappings });
  /**
   * Orders flagged before dispatch, in the same list as the overcharges.
   *
   * They are a different kind of problem but the same piece of work: someone
   * has to look at it, decide, and tell the marketplace. Splitting them across
   * two screens only meant one of the two was never opened.
   */
  // Only orders inside the scoring window. Scores are recomputed over the last
  // thirty days, so an older order still carries whatever the rules said when
  // it was last seen - and it cannot be held back from dispatch now anyway.
  const scoredSince = new Date(Date.now() - 30 * 86400000).toISOString();
  // A flagged order can only be held on the day it goes out, so "today" is
  // read in IST - the day the warehouse is working, not UTC's.
  /**
   * Parcels that came back damaged, short, or holding the wrong thing.
   *
   * Somebody in the warehouse marks the condition when the parcel is opened,
   * and until now that mark went no further: nobody downstream knew there was
   * money to claim back. Each one now turns into a claim waiting to be filed.
   */
  const { data: claimRows } = await supabase
    .from("order_returns")
    .select("id,order_id,awb,condition,return_type,returned_at")
    .is("restored_at", null)
    .in("condition", [...CLAIMABLE_CONDITIONS])
    .order("returned_at", { ascending: false })
    .limit(300);

  type ClaimRow = {
    id: string; order_id: string; awb: string | null;
    condition: string | null; return_type: string | null; returned_at: string | null;
  };
  const claims = (claimRows ?? []) as ClaimRow[];

  const claimOrders = claims.length
    ? ((await supabase.from("orders")
        .select("id,order_number,marketplace,firm,sku,product,quantity,amount,drive_path,order_date")
        .in("id", claims.map((c) => c.order_id))).data ?? []) as {
          id: string; order_number: string; marketplace: string | null; firm: string | null;
          sku: string | null; product: string | null; quantity: number | null;
          amount: number | null; drive_path: string | null; order_date: string | null;
        }[]
    : [];
  const claimOrderById = new Map(claimOrders.map((o) => [o.id, o]));

  const todayIST = new Date(Date.now() + 5.5 * 3600000).toISOString().slice(0, 10);
  const { data: flaggedRows } = await supabase
    .from("orders")
    .select("id,order_number,marketplace,firm,sku,customer_name,city,state,pincode,amount,payment,risk_level,risk_score,risk_reasons,order_date,drive_path,review_status")
    .eq("risk_level", "RED")
    .gte("created_at", scoredSince)
    .order("risk_score", { ascending: false })
    .limit(300);

  type Flagged = {
    id: string; order_number: string; marketplace: string | null; firm: string | null;
    sku: string | null; customer_name: string | null; city: string | null; state: string | null;
    pincode: string | null; amount: number | null; payment: string | null;
    risk_level: string; risk_score: number | null; risk_reasons: unknown;
    order_date: string | null; drive_path: string | null; review_status: string | null;
  };

  const dispatchDay = (o: { drive_path: string | null; order_date: string | null }) =>
    dispatchDateFromPath(o.drive_path) ?? o.order_date?.slice(0, 10) ?? null;

  for (const o of (flaggedRows ?? []) as Flagged[]) {
    const reasons = Array.isArray(o.risk_reasons) ? (o.risk_reasons as string[]) : [];
    const issue = riskIssue(o.risk_level, reasons);
    const account = `${o.firm ?? "Unassigned"} · ${o.marketplace ?? "Unknown"}`;
    tickets.push({
      key: `risk|${o.id}`, kind: "risk",
      platform: o.marketplace ?? "", firm: o.firm ?? "", account,
      // The day that matters is the day the parcel goes out, which is the
      // Drive folder it arrived in - not the day the buyer placed the order.
      // Today's folder holds orders placed over the previous fortnight, so
      // reading the order date here hid every one of them.
      ref: o.order_number, itemRef: "", sku: o.sku ?? "", day: dispatchDay(o) ?? "",
      fee: "High risk", claimKey: "high_risk", weight: 0, zone: "", value: Number(o.amount ?? 0),
      charged: 0, expected: 0, excess: 0, slab: "",
      category: o.payment ?? "", score: o.risk_score ?? 0, reasons,
      sameDay: dispatchDay(o) === todayIST,
      title: issue,
      body: [
        `Order ${o.order_number} was flagged before dispatch`
          + `${o.risk_score ? `, risk score ${o.risk_score}` : ""}.`,
        "",
        "Why it was flagged:",
        ...(reasons.length ? reasons.map((r) => `• ${r}`) : ["• flagged before dispatch"]),
        "",
        `Customer: ${o.customer_name ?? "—"}`,
        `City / State: ${[o.city, o.state].filter(Boolean).join(", ") || "—"}  |  Pincode: ${o.pincode ?? "—"}`,
        `SKU: ${o.sku ?? "—"}  |  Amount: ${rupees(Number(o.amount ?? 0))}  |  Payment: ${o.payment ?? "—"}`,
        `Seller account: ${account}`,
        `Review status: ${o.review_status ?? "—"}`,
      ].join("\n"),
      ticket: null,
    });
  }

  for (const t of tickets) {
    t.ticket = asRaised(t.kind === "risk"
      ? byOrder.get(t.ref)
      : byFee.get(`${t.ref}|${t.claimKey}`) ?? byFee.get(`${t.ref}|${t.title}`));
  }

  // What was flagged but never reported in time. Only the count is wanted:
  // nothing can be done about them now, and a list would only be a list of
  // regrets.
  const missed = tickets.filter((t) => t.kind === "risk" && !t.sameDay && !t.ticket).length;
  // A flagged order can only be reported on its own day, so the group holds
  // today's and nothing else. One raised yesterday is finished business and
  // kept out even though its ticket is still open.
  for (const c of claims) {
    const o = claimOrderById.get(c.order_id);
    if (!o) continue;
    const account = `${o.firm ?? "Unassigned"} \u00b7 ${o.marketplace ?? "Unknown"}`;
    const day = c.returned_at?.slice(0, 10) ?? dispatchDateFromPath(o.drive_path) ?? "";
    const value = Number(o.amount ?? 0);
    const kindWord = c.return_type === "RTO" ? "RTO" : "customer return";

    tickets.push({
      key: `claim|${c.id}`, kind: "claim",
      platform: o.marketplace ?? "", firm: o.firm ?? "", account,
      ref: o.order_number, itemRef: c.awb ?? "", sku: o.sku ?? "", day,
      fee: "Return claim", claimKey: "return_claim",
      weight: 0, zone: "", value,
      // The whole order value is what is being claimed back: the goods came
      // back unsellable, so the sale is a loss rather than a shortfall on it.
      charged: value, expected: 0, excess: value,
      slab: c.condition ?? "", category: c.condition ?? "",
      score: 0, reasons: [c.condition ?? "", kindWord].filter(Boolean),
      sameDay: true,
      title: `${c.condition} on return of order ${o.order_number}`,
      body: [
        `Order ${o.order_number} came back ${(c.condition ?? "").toLowerCase()} on a ${kindWord}.`,
        "",
        `SKU: ${o.sku ?? "\u2014"}`,
        o.product ? `Product: ${o.product}` : "",
        `Quantity: ${o.quantity ?? 1}`,
        `Order value: ${rupees(value)}`,
        c.awb ? `Return AWB: ${c.awb}` : "",
        c.returned_at ? `Marked on: ${prettyDay(c.returned_at)}` : "",
        "",
        "The goods cannot be sold again in this condition, so the loss sits with us unless it is claimed.",
      ].filter(Boolean).join("\n"),
      ticket: null,
    });
  }

  const live = tickets.filter((t) => t.kind !== "risk" || t.sameDay);

  // Overcharges first, by what they cost; flagged orders after, by score.
  live.sort((a, b) => (b.excess - a.excess) || (b.score - a.score));

  // Links to the photographs a weight claim needs, so the sheet can be built
  // in the browser without another round trip.
  const { data: evidenceRows } = await supabase.from("lbh_evidence").select("sku,kind,url");
  const evidence = (evidenceRows ?? []) as { sku: string; kind: string; url: string }[];

  return (
    <>
      <PageHeader
        title="Team Breakdown"
        subtitle="Who is responsible for what, how long one round takes and how often it comes round."
      />
      {/* Tickets first: they are the money, and they go stale. Then who is
          carrying what and what was written down today, and the standing
          responsibilities last, since those change rarely. */}
      <TicketsCard rows={live} missed={missed} evidence={evidence} />
      <WorkloadCard tickets={live} tasks={tasks} />
      <NotesCard notes={dailyNotes} />
      <TasksCard tasks={tasks} updates={taskUpdates} phones={phones} />
      <TeamBreakdownView rows={rows} />
    </>
  );
}
