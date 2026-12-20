"use client";
import { useState } from "react";
import { CircleAlert, Search } from "lucide-react";
import { Card, CardBody, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { rupees } from "@/lib/utils";
import { prettyDay } from "@/lib/ist";
import type { OrderLine } from "@/app/api/finance/order/route";

type Near = { ref: string; platform: string | null; firm: string | null; sku: string | null; payment_date: string | null; settlement: number };

const PARTS: { key: keyof OrderLine; label: string }[] = [
  { key: "sale", label: "Sale" },
  { key: "sale_return", label: "Sale reversed" },
  { key: "commission", label: "Commission" },
  { key: "fixed_fee", label: "Fixed fee" },
  { key: "collection_fee", label: "Collection fee" },
  { key: "shipping", label: "Shipping" },
  { key: "return_charges", label: "Return shipping" },
  { key: "ads", label: "Advertisement" },
  { key: "recovery", label: "Affiliate fee" },
  { key: "compensation", label: "Compensation" },
  { key: "tax", label: "TCS / TDS / GST" },
  { key: "other", label: "Other adjustments" },
];

/**
 * One order, every rupee the marketplace moved on it.
 *
 * The rest of this tab is about SKUs over a range; this is the opposite
 * question, asked about a parcel in your hand. It reads the whole settlement
 * history of that order, not just the chosen range, because a return lands
 * weeks after the sale and the two have to be seen together.
 */
export function OrderLookup() {
  const [ref, setRef] = useState("");
  const [lines, setLines] = useState<OrderLine[] | null>(null);
  const [near, setNear] = useState<Near[]>([]);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  async function look(q: string) {
    const term = q.trim();
    if (term.length < 4) return;
    setBusy(true); setProblem(null); setNear([]);
    try {
      const res = await fetch(`/api/finance/order?ref=${encodeURIComponent(term)}`);
      const out = await res.json();
      if (!res.ok) throw new Error(out.error ?? "That lookup failed.");
      setLines(out.lines ?? []);
      setNear(out.near ?? []);
    } catch (e) {
      setProblem(e instanceof Error ? e.message : "That lookup failed.");
    } finally {
      setBusy(false);
    }
  }

  const sum = (k: keyof OrderLine) =>
    (lines ?? []).reduce((a, l) => a + Number(l[k] ?? 0), 0);
  const net = sum("settlement");
  const head = lines?.[0];

  return (
    <Card className="mb-4">
      <CardHeader className="flex-wrap gap-2">
        <div>
          <CardTitle>Look up one order</CardTitle>
          <p className="mt-0.5 text-[13px] text-ink-500">
            Every rupee the marketplace moved on it, across all payment dates
          </p>
        </div>
      </CardHeader>
      <CardBody>
        <form onSubmit={(e) => { e.preventDefault(); void look(ref); }} className="mb-3 flex flex-wrap gap-2">
          <div className="relative min-w-56 flex-1">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-400" />
            <Input value={ref} onChange={(e) => setRef(e.target.value)}
              placeholder="Order number from the label, with or without OD"
              className="h-8 pl-8 text-[13px]" />
          </div>
          <button type="submit" disabled={busy || ref.trim().length < 4}
            className="rounded-input border border-ink-200 bg-white px-3 py-1.5 text-[13px] text-ink-700 hover:border-ink-300 disabled:opacity-60">
            {busy ? "Looking…" : "Look up"}
          </button>
          {lines ? (
            <button type="button" onClick={() => { setRef(""); setLines(null); setNear([]); }}
              className="rounded-input border border-ink-200 px-2 py-1.5 text-[12px] text-ink-600 hover:border-ink-300">
              Clear
            </button>
          ) : null}
        </form>

        {problem ? (
          <p className="flex items-center gap-2 text-[12px] text-danger">
            <CircleAlert className="h-4 w-4" strokeWidth={1.75} />{problem}
          </p>
        ) : null}

        {lines && !lines.length ? (
          <div className="text-[13px] text-ink-500">
            <p>No settlement line carries that order number yet. A sale usually appears a week or two after dispatch.</p>
            {near.length ? (
              <div className="mt-2">
                <p className="text-[12px] text-ink-500">Close matches:</p>
                <ul className="mt-1 space-y-0.5">
                  {near.map((n) => (
                    <li key={n.ref}>
                      <button type="button" onClick={() => { setRef(n.ref); void look(n.ref); }}
                        className="sku text-[12px] text-brand-700 hover:underline">
                        {n.ref}
                      </button>
                      <span className="ml-2 text-[12px] text-ink-500">
                        {n.sku ?? "—"} · {n.firm ?? "—"} · {n.payment_date ? prettyDay(n.payment_date) : "—"}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
          </div>
        ) : null}

        {lines && lines.length ? (
          <>
            <div className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px]">
              <span className="sku font-medium text-ink-900">{head?.sku ?? "—"}</span>
              <span className="text-ink-500">{head?.firm ?? "—"} · {head?.platform ?? "—"}</span>
              {head?.sub_category ? <Badge>{head.sub_category}</Badge> : null}
              {head?.quantity && head.quantity > 1 ? <Badge tone="warn">{head.quantity} units</Badge> : null}
              {head?.return_type && head.return_type.toLowerCase() !== "na"
                ? <Badge tone="danger">{head.return_type}</Badge> : null}
              {head?.shipping_zone ? (
                <span className="text-[12px] text-ink-500">
                  {head.shipping_zone} · {Math.max(Number(head.dead_weight ?? 0), Number(head.volumetric_weight ?? 0))} kg
                </span>
              ) : null}
              <span className="ml-auto text-[12px] text-ink-500">
                {lines.length} line{lines.length === 1 ? "" : "s"}
              </span>
            </div>

            <div className="grid gap-x-6 gap-y-0.5 sm:grid-cols-2">
              {PARTS.map(({ key, label }) => {
                const v = sum(key);
                if (!v) return null;
                return (
                  <div key={key} className="flex items-baseline justify-between border-b border-ink-100 py-1">
                    <span className="text-[13px] text-ink-600">{label}</span>
                    <span className={`tabular text-[13px] ${v < 0 ? "text-danger" : "text-ok"}`}>{rupees(v)}</span>
                  </div>
                );
              })}
            </div>

            <div className="mt-2 flex items-baseline justify-between border-t-2 border-ink-200 pt-2">
              <span className="text-[13px] font-medium text-ink-900">Reached the bank</span>
              <span className={`tabular text-[17px] font-semibold ${net < 0 ? "text-danger" : "text-ok"}`}>
                {rupees(net)}
              </span>
            </div>

            <ul className="mt-3 space-y-1">
              {lines.map((l, i) => (
                <li key={i} className="flex flex-wrap items-center gap-x-3 text-[12px] text-ink-500">
                  <span>{l.payment_date ? prettyDay(l.payment_date) : "—"}</span>
                  <span>{l.kind}</span>
                  {l.status ? <span>{l.status}</span> : null}
                  <span className={`tabular ml-auto ${Number(l.settlement) < 0 ? "text-danger" : "text-ok"}`}>
                    {rupees(Number(l.settlement))}
                  </span>
                </li>
              ))}
            </ul>
          </>
        ) : null}
      </CardBody>
    </Card>
  );
}
