"use client";

import { useMemo, useState } from "react";
import { ArrowDownRight, ArrowUpRight, Minus } from "lucide-react";
import { Card, CardBody, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableWrap, Th, Td, Tr } from "@/components/ui/table";
import { count, rupees } from "@/lib/utils";
import { prettyDay } from "@/lib/ist";
import {
  deductionsOf, fold, insightsFrom, movement, n,
  type Overview, type SliceRow,
} from "@/lib/finance-overview";
import { DayChart, Donut, FIN, Spark, type Series } from "./finance-charts";

/** Deductions are costs: rising is bad, even though the number goes up. */
type Sense = "up-good" | "up-bad" | "flat";

function Kpi({ label, value, previous, sense = "up-good", spark, tip }: {
  label: string; value: number; previous?: number; sense?: Sense;
  spark?: number[]; tip: string;
}) {
  const move = previous === undefined ? null : movement(value, previous);
  const good = move === null || move === 0 ? null : (sense === "up-bad" ? move < 0 : move > 0);
  const Icon = move === null || move === 0 ? Minus : move > 0 ? ArrowUpRight : ArrowDownRight;

  return (
    <div className="rounded-card border border-ink-200 bg-white p-3.5" title={tip}>
      <div className="text-[11px] font-semibold uppercase tracking-[0.07em] text-ink-500">{label}</div>
      <div className="mt-1 text-[22px] font-semibold leading-none tabular text-ink-900">{rupees(value)}</div>
      {move === null ? (
        <div className="mt-1.5 text-[11px] text-ink-400">No earlier period to compare</div>
      ) : (
        <div className={`mt-1.5 flex items-center gap-1 text-[11.5px] ${
          good === null ? "text-ink-500" : good ? "text-ok" : "text-danger"}`}>
          <Icon className="h-3.5 w-3.5" strokeWidth={2} />
          <span className="tabular font-medium">{Math.abs(move)}%</span>
          <span className="text-ink-500">vs {rupees(previous ?? 0)}</span>
        </div>
      )}
      {spark && spark.length > 1 ? (
        <Spark values={spark} colour={sense === "up-bad" ? FIN.short : FIN.over} />
      ) : null}
    </div>
  );
}

/** One metric, both platforms or every firm, drawn as bars against the best. */
function Compare({ rows, label, pick, money = true }: {
  rows: SliceRow[]; label: string; pick: (r: SliceRow) => number; money?: boolean;
}) {
  const named = rows.map((r) => ({ name: r.platform ?? r.firm ?? "—", value: pick(r) }));
  const top = Math.max(1, ...named.map((r) => Math.abs(r.value)));
  return (
    <div>
      <div className="text-[11px] font-semibold uppercase tracking-[0.07em] text-ink-500">{label}</div>
      <ul className="mt-1.5 space-y-1.5">
        {named.sort((a, b) => b.value - a.value).map((r) => (
          <li key={r.name}>
            <div className="flex items-baseline justify-between gap-2 text-[12.5px]">
              <span className="truncate text-ink-700">{r.name}</span>
              <span className="tabular font-medium text-ink-900">
                {money ? rupees(r.value) : count(r.value)}
              </span>
            </div>
            <div className="mt-0.5 h-1.5 w-full overflow-hidden rounded-full bg-ink-100">
              <div className="h-full rounded-full bg-brand-500"
                style={{ width: `${Math.max(2, (Math.abs(r.value) / top) * 100)}%` }} />
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

const SERIES: Series[] = [
  { key: "gross", label: "Gross revenue", colour: "#a5c384", kind: "bar" },
  { key: "settlement", label: "Net settlement", colour: "#3c5a24", kind: "bar" },
  { key: "deductions", label: "Deductions", colour: "#b4401a", kind: "line" },
  { key: "return_shipping", label: "Return shipping", colour: "#b8923f", kind: "line" },
  { key: "commission", label: "Commission", colour: "#6d5bb5", kind: "line" },
  { key: "ads", label: "Advertising", colour: "#716c61", kind: "line" },
];

export function OverviewTab({ data }: { data: Overview }) {
  const [on, setOn] = useState<string[]>(["gross", "settlement", "deductions"]);
  const [grain, setGrain] = useState<"day" | "week" | "month">("day");

  const t = data.totals, p = data.previous;
  const rows = useMemo(() => fold(data.daily, grain), [data.daily, grain]);
  const insights = useMemo(() => insightsFrom(data), [data]);

  const deductions = deductionsOf(t);
  const prevDeductions = deductionsOf(p);
  const orders = n(t.orders);
  const settlement = n(t.settlement);
  const gross = n(t.gross);

  // A sparkline reads the daily series, so a card with no daily figure of its
  // own simply has no line rather than a flat one pretending to be data.
  const line = (k: keyof (typeof data.daily)[number]) => data.daily.map((d) => Number(d[k] ?? 0));

  const toggle = (k: string) =>
    setOn((cur) => (cur.includes(k) ? cur.filter((x) => x !== k) : [...cur, k]));

  const stats = [
    ["Average daily revenue", rupees(gross / Math.max(1, data.days))],
    ["Average daily settlement", rupees(settlement / Math.max(1, data.days))],
    ["Average daily deductions", rupees(deductions / Math.max(1, data.days))],
    ["Average order value", orders ? rupees(gross / orders) : "—"],
    ["Settlement per order", orders ? rupees(settlement / orders) : "—"],
    ["Return shipping per order", orders ? rupees(n(t.return_shipping) / orders) : "—"],
    ["Deductions as share of revenue", gross ? `${Math.round((deductions / gross) * 100)}%` : "—"],
    ["Settlement as share of revenue", gross ? `${Math.round((settlement / gross) * 100)}%` : "—"],
  ] as const;

  const best = [...data.daily].sort((a, b) => b.gross - a.gross)[0];
  const worst = [...data.daily].filter((d) => d.gross > 0).sort((a, b) => a.gross - b.gross)[0];
  const costliest = [...data.daily].sort((a, b) => b.deductions - a.deductions)[0];

  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Kpi label="Gross revenue" value={gross} previous={n(p.gross)} spark={line("gross")}
          tip="Sale value on every settled order line, before anything was taken off." />
        <Kpi label="Net settlement" value={settlement} previous={n(p.settlement)} spark={line("settlement")}
          tip="What the marketplace settled after all deductions, advertising and fines." />
        <Kpi label="Total deductions" value={deductions} previous={prevDeductions} sense="up-bad"
          spark={line("deductions")}
          tip="Commission, shipping and fixed fees, return shipping, tax, advertising, fines and recovery." />
        <Kpi label="Returns value" value={Math.abs(n(t.returns_value))} sense="up-bad"
          tip="Sale value reversed on returned orders in this period." />

        <Kpi label="Return shipping" value={n(t.return_shipping)} previous={n(p.return_shipping)}
          sense="up-bad" spark={line("return_shipping")}
          tip="What the marketplace charged to bring parcels back." />
        <Kpi label="Commission" value={n(t.commission)} previous={n(p.commission)} sense="up-bad"
          spark={line("commission")} tip="Marketplace commission on settled orders." />
        <Kpi label="Shipping & fixed fees" value={n(t.shipping_fees)} previous={n(p.shipping_fees)}
          sense="up-bad" tip="Forward shipping, fixed fee and collection fee together." />
        <Kpi label="Advertising" value={n(t.ads)} previous={n(p.ads)} sense="up-bad" spark={line("ads")}
          tip="Advertising billed through the settlement file." />

        <Kpi label="Platform fines" value={n(t.fines)} previous={n(p.fines)} sense="up-bad"
          tip="Penalties the marketplace charged, where its file reports them separately." />
        <Kpi label="Compensation received" value={n(t.compensation)} previous={n(p.compensation)}
          tip="Paid back by the marketplace for lost or damaged parcels." />
        <Kpi label="Recovery" value={n(t.recovery)} previous={n(p.recovery)} sense="up-bad"
          tip="Amounts the marketplace recovered from settlements." />
        <Kpi label="Settlement per order" value={orders ? settlement / orders : 0} sense="flat"
          tip={`${count(orders)} settled order lines in this range.`} />
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Daily financial performance</CardTitle>
          <div className="flex gap-1">
            {(["day", "week", "month"] as const).map((g) => (
              <button key={g} type="button" onClick={() => setGrain(g)}
                className={`rounded-md px-2 py-1 text-[11.5px] font-medium capitalize transition-colors ${
                  grain === g ? "bg-brand-700 text-white" : "text-ink-600 hover:bg-ink-100"}`}>
                {g}
              </button>
            ))}
          </div>
        </CardHeader>
        <CardBody>
          <div className="mb-3 flex flex-wrap gap-1.5">
            {SERIES.map((s) => (
              <button key={s.key} type="button" onClick={() => toggle(s.key)}
                className={`flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11.5px] transition-colors ${
                  on.includes(s.key)
                    ? "border-ink-300 bg-ink-50 text-ink-800"
                    : "border-ink-200 text-ink-400 hover:text-ink-600"}`}>
                <span className="h-2 w-2 rounded-full"
                  style={{ background: on.includes(s.key) ? s.colour : "#d6d1c6" }} />
                {s.label}
              </button>
            ))}
          </div>
          <DayChart rows={rows as unknown as { day: string; [k: string]: number | string }[]}
            series={SERIES} on={on} />
          <div className="mt-2 flex justify-between text-[11px] text-ink-500">
            <span>{rows[0]?.day ?? ""}</span><span>{rows[rows.length - 1]?.day ?? ""}</span>
          </div>
        </CardBody>
      </Card>

      {insights.length > 0 && (
        <Card>
          <CardHeader><CardTitle>What the figures say</CardTitle></CardHeader>
          <CardBody>
            <ul className="space-y-1.5">
              {insights.map((i, k) => (
                <li key={k} className="flex items-start gap-2 text-[13px]">
                  <span className={`mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full ${
                    i.tone === "good" ? "bg-ok" : i.tone === "bad" ? "bg-danger" : "bg-ink-300"}`} />
                  <span className="text-ink-700">{i.text}</span>
                </li>
              ))}
            </ul>
          </CardBody>
        </Card>
      )}

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader><CardTitle>Where the deductions went</CardTitle></CardHeader>
          <CardBody>
            <Donut parts={[
              { label: "Return shipping", value: n(t.return_shipping), colour: "#b4401a" },
              { label: "Shipping & fixed fees", value: n(t.shipping_fees), colour: "#3c5a24" },
              { label: "Commission", value: n(t.commission), colour: "#6d5bb5" },
              { label: "Tax", value: n(t.tax), colour: "#5e8437" },
              { label: "Advertising", value: n(t.ads), colour: "#716c61" },
              { label: "Fines", value: n(t.fines), colour: "#b8923f" },
              { label: "Recovery", value: n(t.recovery), colour: "#a5c384" },
            ]} />
          </CardBody>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Flipkart against Meesho</CardTitle>
          </CardHeader>
          <CardBody className="grid gap-4 sm:grid-cols-2">
            <Compare rows={data.platforms} label="Net settlement" pick={(r) => r.settlement} />
            <Compare rows={data.platforms} label="Gross revenue" pick={(r) => r.gross} />
            <Compare rows={data.platforms} label="Return shipping" pick={(r) => r.return_shipping} />
            <Compare rows={data.platforms} label="Settled orders" pick={(r) => r.orders} money={false} />
          </CardBody>
        </Card>
      </div>

      <Card>
        <CardHeader><CardTitle>Firm by firm</CardTitle></CardHeader>
        <CardBody className="px-0 pb-0">
          <TableWrap>
            <Table>
              <thead>
                <Tr>
                  <Th>Firm</Th><Th className="text-right">Orders</Th>
                  <Th className="text-right">Gross</Th><Th className="text-right">Settlement</Th>
                  <Th className="text-right">Kept</Th>
                  <Th className="text-right">Return shipping</Th>
                  <Th className="text-right">Commission</Th>
                  <Th className="text-right">Shipping & fees</Th>
                  <Th className="text-right">Advertising</Th>
                </Tr>
              </thead>
              <tbody>
                {data.firms.map((f) => {
                  const kept = f.gross > 0 ? Math.round((f.settlement / f.gross) * 100) : null;
                  return (
                    <Tr key={f.firm}>
                      <Td className="font-medium text-ink-800">{f.firm}</Td>
                      <Td className="tabular text-right">{count(f.orders)}</Td>
                      <Td className="tabular text-right">{rupees(f.gross)}</Td>
                      <Td className="tabular text-right font-semibold">{rupees(f.settlement)}</Td>
                      <Td className="tabular text-right text-ink-600">{kept === null ? "—" : `${kept}%`}</Td>
                      <Td className="tabular text-right text-ink-600">{rupees(f.return_shipping)}</Td>
                      <Td className="tabular text-right text-ink-600">{rupees(f.commission)}</Td>
                      <Td className="tabular text-right text-ink-600">{rupees(f.shipping_fees)}</Td>
                      <Td className="tabular text-right text-ink-600">{rupees(f.ads)}</Td>
                    </Tr>
                  );
                })}
              </tbody>
            </Table>
          </TableWrap>
        </CardBody>
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader><CardTitle>The period in figures</CardTitle></CardHeader>
          <CardBody>
            <dl className="grid gap-x-6 gap-y-1.5 sm:grid-cols-2">
              {stats.map(([k, v]) => (
                <div key={k} className="flex items-baseline justify-between gap-3 text-[12.5px]">
                  <dt className="text-ink-600">{k}</dt>
                  <dd className="tabular font-medium text-ink-900">{v}</dd>
                </div>
              ))}
            </dl>
            <div className="mt-3 space-y-1 border-t border-ink-100 pt-3 text-[12.5px] text-ink-600">
              {best ? <div>Best day: <strong className="text-ink-900">{prettyDay(best.day)}</strong> · {rupees(best.gross)}</div> : null}
              {worst ? <div>Quietest day: <strong className="text-ink-900">{prettyDay(worst.day)}</strong> · {rupees(worst.gross)}</div> : null}
              {costliest ? <div>Heaviest deductions: <strong className="text-ink-900">{prettyDay(costliest.day)}</strong> · {rupees(costliest.deductions)}</div> : null}
            </div>
          </CardBody>
        </Card>

        <Card>
          <CardHeader><CardTitle>Settlement reconciliation</CardTitle></CardHeader>
          <CardBody>
            <dl className="space-y-1.5 text-[12.5px]">
              <div className="flex items-baseline justify-between gap-3">
                <dt className="text-ink-600">Marketplace reported on order lines</dt>
                <dd className="tabular font-medium text-ink-900">{rupees(n(t.reported))}</dd>
              </div>
              <div className="flex items-baseline justify-between gap-3">
                <dt className="text-ink-600">Worked out from the same lines</dt>
                <dd className="tabular font-medium text-ink-900">{rupees(settlement + n(t.ads) + n(t.fines))}</dd>
              </div>
              <div className="flex items-baseline justify-between gap-3">
                <dt className="text-ink-600">Advertising and fines billed apart</dt>
                <dd className="tabular font-medium text-danger">− {rupees(n(t.ads) + n(t.fines))}</dd>
              </div>
              <div className="flex items-baseline justify-between gap-3 border-t border-ink-100 pt-1.5">
                <dt className="font-medium text-ink-800">Net settlement for the period</dt>
                <dd className="tabular font-semibold text-ink-900">{rupees(settlement)}</dd>
              </div>
            </dl>
            <p className="mt-3 text-[11.5px] leading-relaxed text-ink-500">
              This compares the marketplace&rsquo;s own reported figure against the one worked
              out from the same file. Money actually credited to the bank is not held in this
              system, so it is not claimed here as if it were.
            </p>
          </CardBody>
        </Card>
      </div>
    </div>
  );
}
