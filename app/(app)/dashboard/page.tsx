import Link from "next/link";
import { AlertTriangle, Copy, FolderOpen } from "lucide-react";
import { requireStaff } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { readOrdersInRange, readActiveState, readParcelLabelsInRange, readAll } from "@/lib/orders";
import { parcelAwbMap, expandParcels } from "@/lib/parcels";
import { duplicateGroups, duplicateRiskResolver, ticketRiskResolver, groupRelated, sharePercents, tally } from "@/lib/dashboard-stats";
import { resolveRange, type RangeKey, prettyDateTime } from "@/lib/ist";
import { count, rupees } from "@/lib/utils";
import { PageHeader } from "@/components/page-header";
import { DateRangePicker } from "@/components/date-range";
import { Card, CardBody, CardHeader, CardTitle, StatCard } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { SyncDriveButton } from "@/components/sync-drive-button";
import { PendingPanel } from "./pending-panel";
import { RaiseTicketButton } from "@/components/raise-ticket-button";
import { riskIssue } from "./risk-issue";
import type { AppSettingsRow } from "@/lib/rows";
import { DriveErrorBanner } from "@/components/drive-error-banner";

export const dynamic = "force-dynamic";

type Search = { range?: string; from?: string; to?: string };

export default async function DashboardPage({ searchParams }: { searchParams: Promise<Search> }) {
  const staff = await requireStaff();
  const sp = await searchParams;
  const rangeKey = (sp.range as RangeKey) || "today";
  const { from, to } = resolveRange(rangeKey, sp.from, sp.to);

  const supabase = await createClient();
  const [orders, active, labels, settings, sourceCounts, issueCount, openTickets] = await Promise.all([
    readOrdersInRange(from, to),
    readActiveState(),
    readParcelLabelsInRange(from, to),
    supabase.from("app_settings").select("drive_root_folder,drive_last_sync_at,drive_last_error").eq("id", 1).maybeSingle(),
    // Only the tallies are shown, so they are counted in the database rather
    // than by pulling every row back and counting them here.
    Promise.all([
      supabase.from("source_files").select("id", { count: "exact", head: true }).eq("source", "drive"),
      supabase.from("source_files").select("id", { count: "exact", head: true }).eq("source", "drive").eq("status", "PROCESSED"),
      supabase.from("source_files").select("id", { count: "exact", head: true }).eq("source", "drive").eq("status", "FAILED"),
      supabase.from("source_files").select("id", { count: "exact", head: true }).eq("source", "drive").eq("status", "DUPLICATE"),
    ]),
    supabase.from("extraction_issues").select("id", { count: "exact", head: true }).eq("resolved", false),
    supabase.from("support_tickets").select("id", { count: "exact", head: true }).eq("status", "OPEN"),
  ]);

  // A dispatch is one tracking number, not one order: an order that went out in
  // two parcels was two dispatches, and the Order Details screen counts it that
  // way too. Cancelled and returned parcels never count towards the total.
  const liveOrders = orders.filter((o) => !active.excluded.has(o.id) && !active.returnedOrderIds.has(o.id));
  const live = expandParcels(
    liveOrders,
    parcelAwbMap(labels.map((l) => ({ order_number: l.order_number, awb: l.awb }))),
    active.returns,
  );
  const dupGroups = duplicateGroups(labels, from, to);
  const markDuplicate = duplicateRiskResolver(dupGroups);
  const scored = live.map((o) => ticketRiskResolver(markDuplicate(o)));

  const red = scored.filter((o) => o.risk_level === "RED");
  const yellow = scored.filter((o) => o.risk_level === "YELLOW");
  const green = scored.filter((o) => o.risk_level === "GREEN");
  const [redPc, yellowPc, greenPc] = sharePercents([red.length, yellow.length, green.length]);

  const byPlatform = tally(live, (o) => o.marketplace || "Other");
  const cod = live.filter((o) => o.payment === "COD").length;
  const prepaid = live.filter((o) => o.payment === "PREPAID").length;
  const unknownPay = live.length - cod - prepaid;
  const value = live.reduce((sum, o) => sum + Number(o.amount ?? 0), 0);

  const rangeReturns = active.returns.filter((r) => {
    const d = r.returned_at?.slice(0, 10);
    return !!d && d >= from && d <= to;
  });
  const rto = rangeReturns.filter((r) => r.return_type === "RTO").length;
  const customerReturns = rangeReturns.length - rto;

  const excludedInRange = orders.filter((o) => active.excluded.has(o.id)).length;
  const pendingReview = scored.filter((o) => o.review_status === "PENDING" && o.risk_level !== "GREEN");
  const related = groupRelated(scored.filter((o) => o.risk_level !== "GREEN")).filter((g) => g.length > 1).slice(0, 6);

  // Tickets already recorded, so a group that has been reported shows as done
  // instead of inviting a second report of the same thing.
  const { data: raisedRows } = await supabase.from("support_tickets").select("order_number,issue");
  const raisedIssues = new Set(((raisedRows ?? []) as { order_number: string | null; issue: string | null }[])
    .map((t) => `${t.order_number ?? ""}|${t.issue ?? ""}`));

  const [, processedRes, failedRes, duplicateRes] = sourceCounts;
  const processed = processedRes.count ?? 0;
  const failed = failedRes.count ?? 0;
  const duplicateFiles = duplicateRes.count ?? 0;
  const config = settings.data as AppSettingsRow | null;
  const root = config?.drive_root_folder ?? "ORDER DATA";
  const lastSync = config?.drive_last_sync_at ?? null;

  return (
    <>
      <PageHeader
        title="Dashboard"
        subtitle={<DateRangePicker range={rangeKey} from={from} to={to} />}
        actions={
          <div className="flex items-center gap-3">
            <div className="text-right text-[11px] leading-tight text-ink-500">
              <div>Last Drive sync</div>
              <div className="font-medium text-ink-700">{lastSync ? prettyDateTime(lastSync) : "Never"}</div>
            </div>
            <SyncDriveButton />
          </div>
        }
      />

      {(issueCount.count ?? 0) > 0 && (
        <Link href="/reports?tab=exceptions" className="mb-5 flex items-center gap-3 rounded-card border border-gold-line bg-warn-bg px-4 py-3.5 shadow-card transition-[background-color,box-shadow] duration-150 hover:shadow-lift">
          <AlertTriangle className="h-4 w-4 shrink-0 text-warn" strokeWidth={2} />
          <p className="flex-1 text-[13px] text-ink-800">
            <span className="font-semibold">Reading problems:</span>{" "}
            {count(issueCount.count ?? 0)} order{(issueCount.count ?? 0) === 1 ? "" : "s"} need extraction review. These are separate from risk.
          </p>
          <span className="text-[13px] font-medium text-warn">Open &rarr;</span>
        </Link>
      )}

      {config?.drive_last_error && (
        <DriveErrorBanner error={config.drive_last_error} isAdmin={staff.isAdmin} />
      )}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <StatCard
          label="Total orders" value={count(live.length)}
          caption={Object.entries(byPlatform).map(([k, v]) => `${k} ${count(v)}`).join("  ·  ") || "No dispatches in this range"}
        />
        <StatCard
          label="COD / Prepaid" value={<span>{count(cod)} <span className="text-ink-300">/</span> {count(prepaid)}</span>}
          caption={unknownPay > 0 ? `${count(unknownPay)} not readable from the label` : "Every label read"}
        />
        <StatCard label="Order value" value={rupees(value, 0)} caption="Cancelled and returned not counted" />
        <StatCard
          label="Returns" value={count(rangeReturns.length)} tone={rangeReturns.length ? "warn" : "default"}
          caption={`RTO ${count(rto)}  ·  Customer ${count(customerReturns)}`}
        />
        <StatCard
          label="Cancel / NSZ" value={count(excludedInRange)} tone={excludedInRange ? "warn" : "default"}
          caption="Marked in this period"
        />
      </div>

      <Card className="mt-4">
        <CardHeader>
          <CardTitle>Risk mix</CardTitle>
          <span className="text-[11px] text-ink-500">Advisory only &middot; staff decide</span>
        </CardHeader>
        <CardBody>
          <div className="flex h-2 w-full overflow-hidden rounded-full bg-ink-200">
            {red.length > 0 && <div className="bg-danger" style={{ width: `${redPc ?? 0}%` }} />}
            {yellow.length > 0 && <div className="bg-gold" style={{ width: `${yellowPc ?? 0}%` }} />}
            {green.length > 0 && <div className="bg-brand-500" style={{ width: `${greenPc ?? 0}%` }} />}
          </div>
          <div className="mt-4 grid gap-3 md:grid-cols-3">
            <RiskTile href={`/reports?risk=RED&range=${rangeKey}`} dot="bg-danger" label="High risk · manual review" value={red.length} pc={redPc ?? 0} tone="text-danger" />
            <RiskTile href={`/reports?risk=YELLOW&range=${rangeKey}`} dot="bg-gold" label="Review" value={yellow.length} pc={yellowPc ?? 0} tone="text-warn" />
            <RiskTile href={`/reports?risk=GREEN&range=${rangeKey}`} dot="bg-brand-500" label="Normal" value={green.length} pc={greenPc ?? 0} tone="text-ok" />
          </div>
        </CardBody>
      </Card>

      {dupGroups.length > 0 && (
        <Card className="mt-4 max-w-xs">
          <CardBody className="flex items-center gap-3">
            <Copy className="h-5 w-5 text-danger" strokeWidth={1.75} />
            <div>
              <div className="text-[11px] font-semibold uppercase tracking-[0.07em] text-ink-500">Duplicate orders &middot; high risk</div>
              <div className="mt-0.5 text-[26px] font-semibold leading-none tabular text-danger">{count(dupGroups.length)}</div>
            </div>
          </CardBody>
        </Card>
      )}

      <div className="mt-4">
        <PendingPanel
          pending={pendingReview.map((o) => ({
            id: o.id, order_number: o.order_number, customer_name: o.customer_name,
            city: o.city, state: o.state, sku: o.sku, amount: Number(o.amount ?? 0),
            risk_level: o.risk_level, risk_score: o.risk_score, payment: o.payment,
            marketplace: o.marketplace, firm: o.firm,
            reasons: Array.isArray(o.risk_reasons) ? (o.risk_reasons as string[]) : [],
            raised: raisedIssues.has(`${o.order_number}|${riskIssue(o.risk_level, o.risk_reasons)}`),
          }))}
          openTickets={openTickets.count ?? 0}
        />
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <FolderOpen className="h-4 w-4 text-ink-500" strokeWidth={1.75} /> Google Drive processing
            </CardTitle>
          </CardHeader>
          <CardBody className="p-0">
            <dl className="divide-y divide-ink-100 text-[13px]">
              <Row label="Root folder"><span className="sku">{root}</span></Row>
              <Row label="Last Drive sync">{lastSync ? prettyDateTime(lastSync) : "Never"}</Row>
              <Row label="Drive sync"><Badge tone="neutral">Manual only</Badge></Row>
              <Row label="PDFs processed"><span className="tabular font-medium text-ok">{count(processed)}</span></Row>
              <Row label="PDFs failed"><span className="tabular font-medium text-danger">{count(failed)}</span></Row>
              <Row label="Duplicate PDFs ignored"><span className="tabular">{count(duplicateFiles)}</span></Row>
            </dl>
          </CardBody>
        </Card>

        <Card>
          <CardHeader><CardTitle>Related order groups</CardTitle></CardHeader>
          <CardBody>
            {related.length === 0 ? (
              <p className="py-6 text-center text-sm text-ink-500">No related groups flagged in this range.</p>
            ) : (
              <div className="grid gap-2 sm:grid-cols-2">
                {related.map((group) => {
                  const head = group[0]!;
                  // Every reason, not the first one. A group is flagged for
                  // several things at once and the one that matters is rarely
                  // the one that happens to be first in the list.
                  const reasons = Array.isArray(head.risk_reasons) ? (head.risk_reasons as string[]) : [];
                  const shown = reasons.length ? reasons
                    : [`${group.length} orders to the same customer or address`];
                  const orders = group.map((o) => o.order_number).filter(Boolean);
                  const issue = `${head.risk_level === "RED" ? "High risk" : "Review"}`
                    + `: ${group.length} related orders — ${shown[0]}`;
                  const note = [
                    `${group.length} orders flagged together${head.risk_score ? `, risk score ${head.risk_score}` : ""}.`,
                    "",
                    "Why they were flagged:",
                    ...shown.map((r) => `• ${r}`),
                    "",
                    `Customer: ${head.customer_name ?? "—"}`,
                    `Pincode: ${head.pincode ?? "—"}  |  Payment: ${head.payment ?? "—"}`,
                    "",
                    "Order numbers:",
                    ...orders.map((o) => `• ${o}`),
                  ].join("\n");
                  return (
                    <div key={head.id} className="rounded-md border border-ink-200 p-3">
                      <div className="flex items-center justify-between gap-2">
                        <Badge tone={head.risk_level === "RED" ? "danger" : "warn"}>
                          {head.risk_level === "RED" ? "High risk" : "Review"}
                        </Badge>
                        <span className="tabular text-[11px] text-ink-500">
                          {group.length} orders{head.risk_score ? ` · score ${head.risk_score}` : ""}
                        </span>
                      </div>

                      <ul className="mt-2 space-y-0.5">
                        {shown.map((r, i) => (
                          <li key={i} className="flex gap-1.5 text-[13px] leading-snug text-ink-700">
                            <span className="text-ink-300">&bull;</span>{r}
                          </li>
                        ))}
                      </ul>

                      <div className="mt-2 flex flex-wrap items-center gap-2">
                        <Link
                          href={`/reports?q=${encodeURIComponent(head.pincode ?? head.order_number)}&range=${rangeKey}`}
                          className="rounded-input border border-ink-200 px-2 py-0.5 text-[12px] text-ink-600 hover:border-ink-300"
                        >
                          See the orders
                        </Link>
                        <RaiseTicketButton
                          platform={head.marketplace ?? ""} seller={head.firm ?? ""}
                          orderNumber={head.order_number} issue={issue} note={note}
                          kind="risk_group" done={raisedIssues.has(`${head.order_number}|${issue}`)}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </CardBody>
        </Card>
      </div>
    </>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-4 px-4 py-2.5">
      <dt className="text-ink-600">{label}</dt>
      <dd className="text-right text-ink-900">{children}</dd>
    </div>
  );
}

function RiskTile({ href, dot, label, value, pc, tone }: {
  href: string; dot: string; label: string; value: number; pc: number; tone: string;
}) {
  return (
    <Link href={href} className="rounded-md border border-ink-200 p-3.5 transition-colors hover:border-ink-300 hover:bg-ink-50">
      <div className="flex items-center gap-2">
        <span className={`h-2 w-2 rounded-full ${dot}`} />
        <span className="text-[11px] font-semibold uppercase tracking-[0.07em] text-ink-600">{label}</span>
      </div>
      <div className={`mt-1.5 text-[26px] font-semibold leading-none tabular ${tone}`}>{count(value)}</div>
      <div className="mt-1.5 text-[11px] text-ink-500">{pc}% &middot; click to view orders</div>
    </Link>
  );
}
