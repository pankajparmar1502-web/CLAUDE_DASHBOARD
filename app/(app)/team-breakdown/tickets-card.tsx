"use client";
import { useState } from "react";
import { Check, Copy, Ticket } from "lucide-react";
import { Card, CardBody, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { rupees } from "@/lib/utils";
import { RaiseTicketButton } from "@/components/raise-ticket-button";

export type TicketRow = {
  key: string;
  platform: string; firm: string; account: string;
  ref: string; sku: string; day: string;
  /** Which charge this ticket is about. */
  fee: string;
  weight: number; zone: string; value: number;
  charged: number; expected: number; excess: number;
  slab: string; category: string;
  title: string; body: string;
  /** True once this one has been recorded, so it is not chased twice. */
  raised: boolean;
};

/**
 * Returns the marketplace charged more for than its own rate card allows.
 *
 * Each one is a ticket waiting to be raised, so the card writes the ticket as
 * well as finding it: a title that names the order, and a body carrying every
 * figure the support agent will ask for. Nothing is sent from here - the
 * wording is copied into the marketplace's own ticket form, where the reply
 * and the refund have to live anyway.
 */
export function TicketsCard({ rows }: { rows: TicketRow[] }) {
  const [query, setQuery] = useState("");
  const [copied, setCopied] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);

  const q = query.trim().toLowerCase();
  const shown = q
    ? rows.filter((r) => [r.ref, r.sku, r.account, r.zone, r.category]
        .some((v) => v.toLowerCase().includes(q)) || r.fee.toLowerCase().includes(q))
    : rows;
  const total = rows.reduce((a, r) => a + r.excess, 0);

  async function copy(r: TicketRow) {
    try {
      await navigator.clipboard.writeText(`${r.title}\n\n${r.body}`);
      setCopied(r.key);
      setTimeout(() => setCopied(null), 1600);
    } catch { /* a browser that refuses the clipboard still shows the text */ }
  }

  return (
    <Card className="mb-4">
      <CardHeader className="flex-wrap gap-2">
        <div>
          <CardTitle>Tickets to raise</CardTitle>
          <p className="mt-0.5 text-[13px] text-ink-500">
            Returns charged above the marketplace&rsquo;s own rate card for that category
          </p>
        </div>
        {rows.length ? (
          <Badge tone="warn">{rows.length} to raise · {rupees(total)} overcharged</Badge>
        ) : (
          <Badge tone="ok">Nothing overcharged</Badge>
        )}
      </CardHeader>

      <CardBody>
        {!rows.length ? (
          <p className="text-[13px] text-ink-500">
            Every reverse-shipping charge matches the rate card for its category, weight, order
            value and zone. A category with no rate card saved is not checked at all.
          </p>
        ) : (
          <>
            <Input value={query} onChange={(e) => setQuery(e.target.value)}
              placeholder="Search order, SKU, account, zone, category, fee"
              className="mb-3 h-8 text-[13px]" />

            <ul className="space-y-2">
              {shown.slice(0, 100).map((r) => (
                <li key={r.key} className="rounded-card border border-ink-200 bg-paper">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2">
                    <span className="sku text-[13px] font-medium text-ink-900">{r.ref}</span>
                    <span className="sku text-[12px] text-ink-600">{r.sku}</span>
                    <span className="text-[12px] text-ink-500">{r.account}</span>
                    <Badge tone={r.fee === "Reverse shipping" ? "warn" : "neutral"}>{r.fee}</Badge>
                    {r.zone ? <span className="text-[12px] text-ink-500">{r.zone} · {r.weight} kg</span> : null}
                    <span className="ml-auto text-[12px] text-ink-500">
                      card <span className="tabular text-ink-700">{rupees(r.expected)}</span>
                      {" · "}charged <span className="tabular text-danger">{rupees(r.charged)}</span>
                    </span>
                    <span className="tabular text-[13px] font-semibold text-danger">+{rupees(r.excess)}</span>
                    <button type="button" onClick={() => setOpen(open === r.key ? null : r.key)}
                      className="rounded-input border border-ink-200 px-2 py-0.5 text-[12px] text-ink-600 hover:border-ink-300">
                      {open === r.key ? "Hide" : "Ticket"}
                    </button>
                    <RaiseTicketButton
                      platform={r.platform} seller={r.firm} orderNumber={r.ref}
                      issue={r.title} note={r.body} kind="fee_overcharge" done={r.raised} />
                    <button type="button" onClick={() => void copy(r)}
                      className="inline-flex items-center gap-1 rounded-input border border-ink-200 px-2 py-0.5 text-[12px] text-ink-600 hover:border-ink-300">
                      {copied === r.key
                        ? <><Check className="h-3.5 w-3.5 text-ok" strokeWidth={2} />Copied</>
                        : <><Copy className="h-3.5 w-3.5" strokeWidth={1.75} />Copy</>}
                    </button>
                  </div>

                  {open === r.key ? (
                    <div className="border-t border-ink-100 px-3 py-2">
                      <div className="mb-1 flex items-center gap-1.5 text-[11px] uppercase tracking-wider text-ink-500">
                        <Ticket className="h-3.5 w-3.5" strokeWidth={1.75} />Suggested ticket
                      </div>
                      <p className="text-[13px] font-medium text-ink-900">{r.title}</p>
                      <pre className="mt-1 whitespace-pre-wrap font-sans text-[12px] leading-relaxed text-ink-600">
                        {r.body}
                      </pre>
                    </div>
                  ) : null}
                </li>
              ))}
            </ul>

            {shown.length > 100 ? (
              <p className="mt-2 text-[12px] text-ink-400">
                Showing the 100 largest of {shown.length}. Search to narrow it.
              </p>
            ) : null}
          </>
        )}
      </CardBody>
    </Card>
  );
}
