import Link from "next/link";
import { Copy } from "lucide-react";
import { requireStaff } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { readOrdersInRange, readActiveState, readParcelLabelsInRange } from "@/lib/orders";
import { parcelAwbMap, expandParcels } from "@/lib/parcels";
import { duplicateGroups, duplicateRiskResolver, ticketRiskResolver, sharePercents, tally } from "@/lib/dashboard-stats";
import { resolveRange, type RangeKey, prettyDateTime } from "@/lib/ist";
import { count, rupees } from "@/lib/utils";
import { PageHeader } from "@/components/page-header";
import { DateRangePicker } from "@/components/date-range";
import { Card, CardBody, CardHeader, CardTitle, StatCard } from "@/components/ui/card";
import { SyncDriveButton } from "@/components/sync-drive-button";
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
  const [orders, active, labels, settings, waiting] = await Promise.all([
    readOrdersInRange(from, to),
    readActiveState(),
    readParcelLabelsInRange(from, to),
    supabase.from("app_settings").select("drive_root_folder,drive_last_sync_at,drive_last_error").eq("id", 1).maybeSingle(),
    // Left behind and not yet gone. Not limited to the chosen range: a parcel
    // sitting from last week is exactly the one worth seeing today.
    supabase.from("order_not_picked")
      .select("id,order_number,reported_by,reported_at")
      .is("picked_at", null).order("reported_at", { ascending: false }).limit(200),
  ]);

  const notPicked = (waiting.data ?? []) as {
    id: string; order_number: string; reported_by: string | null; reported_at: string;
  }[];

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
  const [redPc, , greenPc] = sharePercents([red.length, yellow.length, green.length]);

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


  const config = settings.data as AppSettingsRow | null;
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
            {green.length > 0 && <div className="bg-brand-500" style={{ width: `${greenPc ?? 0}%` }} />}
          </div>
          <div className="mt-4 grid gap-3 md:grid-cols-2">
            <RiskTile href={`/reports?risk=RED&range=${rangeKey}`} dot="bg-danger" label="High risk · manual review" value={red.length} pc={redPc ?? 0} tone="text-danger" />
            <RiskTile href={`/reports?risk=GREEN&range=${rangeKey}`} dot="bg-brand-500" label="Normal" value={green.length} pc={greenPc ?? 0} tone="text-ok" />
          </div>

          {/*
            * Parcels the courier boy left behind. Not a risk score — they are
            * packed and waiting — but they sit here because this is the card
            * the morning is run from, and a parcel nobody is looking at is
            * the one that misses its promise date.
            */}
          {notPicked.length > 0 && (
            <div className="mt-3 rounded-md border border-warn/40 bg-warn-bg/40 p-3.5">
              <div className="flex items-center gap-2">
                <span className="h-2 w-2 rounded-full bg-warn" />
                <span className="text-[11px] font-semibold uppercase tracking-[0.07em] text-ink-600">
                  Not picked up &middot; still in the godown
                </span>
              </div>
              <div className="mt-1.5 text-[26px] font-semibold leading-none tabular text-warn">
                {count(notPicked.length)}
              </div>
              <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-[11.5px] text-ink-600">
                {notPicked.slice(0, 12).map((p) => (
                  <span key={p.id} className="tabular">{p.order_number}</span>
                ))}
                {notPicked.length > 12 ? (
                  <span className="text-ink-500">+{notPicked.length - 12} more</span>
                ) : null}
              </div>
            </div>
          )}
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
