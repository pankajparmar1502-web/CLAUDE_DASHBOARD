"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { AlarmClock, Check, Copy, Ticket } from "lucide-react";
import { Card, CardBody, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { rupees } from "@/lib/utils";
import { prettyDay } from "@/lib/ist";
import { RaiseTicketButton } from "@/components/raise-ticket-button";
import { setTicketId, logFollowUp } from "@/lib/ticket-actions";

/** What a ticket already recorded against this row looks like. */
export type RaisedTicket = {
  id: string; ticket_id: string | null; status: string | null;
  ticket_date: string | null; followed_up_at: string | null; followup_count: number;
};

export type TicketRow = {
  key: string;
  /** A fee the marketplace overcharged, or an order flagged before dispatch. */
  kind: "fee" | "risk";
  platform: string; firm: string; account: string;
  /** The id the marketplace's ticket form takes. */
  ref: string;
  /** The item id it bills against, shown beside it where they differ. */
  itemRef: string;
  sku: string; day: string;
  /** Which charge, or which level of risk, this ticket is about. */
  fee: string;
  weight: number; zone: string; value: number;
  charged: number; expected: number; excess: number;
  slab: string; category: string;
  /** Risk rows carry why they were flagged instead of a rate to compare. */
  score: number; reasons: string[];
  title: string; body: string;
  /** Null until one has been recorded against this row. */
  ticket: RaisedTicket | null;
  /**
   * A flagged order can only be reported on the day it goes out: once the
   * parcel has left, the marketplace will not hold it. Older ones are counted
   * as missed rather than offered.
   */
  sameDay: boolean;
};

type Group = { key: string; label: string; rows: TicketRow[]; money: number; chase: boolean };

export function TicketsCard({ rows, missed }: { rows: TicketRow[]; missed: number }) {
  const [open, setOpen] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [copied, setCopied] = useState<string | null>(null);
  const [showing, setShowing] = useState<string | null>(null);

  /**
   * One card a subject. Each is a different job with a different owner and a
   * different rhythm: a fee claim is chased until it is answered, a flagged
   * order is reported once and left.
   */
  const groups: Group[] = [];
  for (const r of rows) {
    const key = r.kind === "risk" ? "High risk" : r.fee;
    let g = groups.find((x) => x.key === key);
    if (!g) {
      g = { key, label: key, rows: [], money: 0, chase: r.kind === "fee" };
      groups.push(g);
    }
    g.rows.push(r);
    g.money += r.excess;
  }
  groups.sort((a, b) => Math.abs(b.money) - Math.abs(a.money) || b.rows.length - a.rows.length);

  const group = groups.find((g) => g.key === open) ?? null;
  const q = query.trim().toLowerCase();
  const shown = (group?.rows ?? []).filter((r) => !q
    || [r.ref, r.itemRef, r.sku, r.account, r.zone, r.category].some((v) => v.toLowerCase().includes(q))
    || r.reasons.some((why) => why.toLowerCase().includes(q)));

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
            Fees charged above the marketplace&rsquo;s own rate card, and orders flagged before dispatch
          </p>
        </div>
      </CardHeader>

      <CardBody>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {groups.map((g) => {
            const waiting = g.rows.filter((r) => !r.ticket?.ticket_id).length;
            return (
              <button key={g.key} type="button"
                onClick={() => { setOpen(open === g.key ? null : g.key); setQuery(""); }}
                className={[
                  "rounded-card border p-3 text-left transition-colors",
                  open === g.key ? "border-brand-400 bg-brand-50" : "border-ink-200 bg-white hover:border-ink-300",
                ].join(" ")}>
                <div className="text-[11px] font-semibold uppercase tracking-[0.07em] text-ink-500">{g.label}</div>
                <div className="tabular mt-1 text-[22px] font-semibold leading-none text-ink-900">
                  {waiting.toLocaleString("en-IN")}
                </div>
                <div className="mt-1 text-[11px] text-ink-500">
                  {g.chase ? <>to raise &middot; {rupees(g.money)} claimed</> : <>to raise today</>}
                  {g.rows.length !== waiting ? <> &middot; {g.rows.length - waiting} done</> : null}
                </div>
              </button>
            );
          })}

          <div className="rounded-card border border-ink-200 bg-paper p-3">
            <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.07em] text-ink-500">
              <AlarmClock className="h-3.5 w-3.5" strokeWidth={1.75} />Missed
            </div>
            <div className="tabular mt-1 text-[22px] font-semibold leading-none text-danger">
              {missed.toLocaleString("en-IN")}
            </div>
            <div className="mt-1 text-[11px] text-ink-500">flagged orders gone past their day</div>
          </div>
        </div>

        {!groups.length ? (
          <p className="mt-3 text-[13px] text-ink-500">
            Every charge matches the rate card for its sub-category, weight, order value and
            zone, and nothing is flagged for today.
          </p>
        ) : null}

        {group ? (
          <div className="mt-4 border-t border-ink-100 pt-4">
            <div className="mb-3 flex flex-wrap items-center gap-2">
              <span className="text-[13px] font-medium text-ink-900">{group.label}</span>
              {group.chase ? (
                <Badge tone="warn">chase until answered</Badge>
              ) : (
                <Badge>raise and leave &mdash; the marketplace confirms or cancels</Badge>
              )}
              <Input value={query} onChange={(e) => setQuery(e.target.value)}
                placeholder="Search order, SKU, account, reason"
                className="ml-auto h-8 max-w-72 text-[13px]" />
            </div>

            <ul className="space-y-2">
              {shown.slice(0, 100).map((r) => (
                <li key={r.key} className="rounded-card border border-ink-200 bg-paper">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2">
                    <span className="sku text-[13px] font-medium text-ink-900">{r.ref}</span>
                    {r.itemRef && r.itemRef !== r.ref ? (
                      <span className="sku text-[11px] text-ink-400" title="Order item ID, the one the fee is billed against">
                        {r.itemRef}
                      </span>
                    ) : null}
                    <span className="sku text-[12px] text-ink-600">{r.sku}</span>
                    <span className="text-[12px] text-ink-500">{r.account}</span>
                    {r.kind === "fee" ? (
                      <span className="ml-auto text-[12px] text-ink-500">
                        card <span className="tabular text-ink-700">{rupees(r.expected)}</span>
                        {" · "}charged <span className="tabular text-danger">{rupees(r.charged)}</span>
                        {" "}<span className="tabular font-semibold text-danger">+{rupees(r.excess)}</span>
                      </span>
                    ) : (
                      <span className="ml-auto line-clamp-1 max-w-80 text-[12px] text-ink-500">
                        {r.reasons[0] ?? "flagged before dispatch"}
                        {r.reasons.length > 1 ? ` +${r.reasons.length - 1}` : ""}
                        {" · "}<span className="tabular font-semibold text-danger">score {r.score}</span>
                      </span>
                    )}
                    <button type="button" onClick={() => setShowing(showing === r.key ? null : r.key)}
                      className="rounded-input border border-ink-200 px-2 py-0.5 text-[12px] text-ink-600 hover:border-ink-300">
                      {showing === r.key ? "Hide" : "Ticket"}
                    </button>
                    <button type="button" onClick={() => void copy(r)}
                      className="inline-flex items-center gap-1 rounded-input border border-ink-200 px-2 py-0.5 text-[12px] text-ink-600 hover:border-ink-300">
                      {copied === r.key
                        ? <><Check className="h-3.5 w-3.5 text-ok" strokeWidth={2} />Copied</>
                        : <><Copy className="h-3.5 w-3.5" strokeWidth={1.75} />Copy</>}
                    </button>
                  </div>

                  <TicketState row={r} />

                  {showing === r.key ? (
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
                Showing the first 100 of {shown.length.toLocaleString("en-IN")}. Search to narrow it.
              </p>
            ) : null}
            {!shown.length ? (
              <p className="text-[13px] text-ink-500">Nothing here matches that.</p>
            ) : null}
          </div>
        ) : null}
      </CardBody>
    </Card>
  );
}

/**
 * Where a ticket stands: not raised, raised but without a number, or raised
 * with one. A fee ticket that has sat unanswered also says how long.
 */
function TicketState({ row }: { row: TicketRow }) {
  const router = useRouter();
  const [, startTransition] = useTransition();
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const t = row.ticket;

  if (!t) {
    if (row.kind === "risk" && !row.sameDay) {
      return (
        <div className="border-t border-ink-100 px-3 py-1.5 text-[12px] text-ink-400">
          Past its day &mdash; the parcel has gone, so there is nothing to hold.
        </div>
      );
    }
    return (
      <div className="border-t border-ink-100 px-3 py-1.5">
        <RaiseTicketButton
          platform={row.platform} seller={row.firm} orderNumber={row.ref}
          issue={row.title} note={row.body}
          kind={row.kind === "risk" ? "risk_order" : "fee_overcharge"} />
      </div>
    );
  }

  const days = t.ticket_date
    ? Math.floor((Date.now() - new Date(t.ticket_date).getTime()) / 86400000)
    : 0;

  if (!t.ticket_id) {
    return (
      <div className="flex flex-wrap items-center gap-2 border-t border-ink-100 px-3 py-1.5">
        <span className="text-[12px] text-warn">Raised here &mdash; add the marketplace&rsquo;s ticket number</span>
        <Input value={value} onChange={(e) => setValue(e.target.value)}
          placeholder="Ticket number" className="h-7 max-w-44 text-[12px]" />
        <button type="button" disabled={busy || !value.trim()}
          onClick={async () => {
            setBusy(true); setProblem(null);
            const r = await setTicketId(t.id, value);
            setBusy(false);
            if (r.ok) startTransition(() => router.refresh());
            else setProblem(r.message);
          }}
          className="rounded-input border border-ink-200 px-2 py-0.5 text-[12px] text-ink-600 hover:border-ink-300 disabled:opacity-60">
          {busy ? "Saving…" : "Save"}
        </button>
        {problem ? <span className="text-[11px] text-danger">{problem}</span> : null}
      </div>
    );
  }

  return (
    <div className="flex flex-wrap items-center gap-2 border-t border-ink-100 px-3 py-1.5">
      <span className="inline-flex items-center gap-1 rounded-input border border-brand-400 bg-brand-50 px-2 py-0.5 text-[12px] text-ok">
        <Check className="h-3.5 w-3.5" strokeWidth={2} />Raised
      </span>
      <span className="sku text-[12px] text-ink-700">{t.ticket_id}</span>
      <span className="text-[12px] text-ink-400">
        {t.ticket_date ? prettyDay(t.ticket_date) : ""}
        {days > 0 ? ` · ${days} day${days === 1 ? "" : "s"} ago` : " · today"}
      </span>

      {row.kind === "fee" && t.status !== "RESOLVED" ? (
        <>
          <span className="ml-auto text-[12px] text-ink-500">
            {t.followup_count
              ? `chased ${t.followup_count}×${t.followed_up_at ? `, last ${prettyDay(t.followed_up_at.slice(0, 10))}` : ""}`
              : "no reply yet"}
          </span>
          <button type="button" disabled={busy}
            onClick={async () => {
              setBusy(true);
              await logFollowUp(t.id, t.followup_count);
              setBusy(false);
              startTransition(() => router.refresh());
            }}
            className="rounded-input border border-ink-200 px-2 py-0.5 text-[12px] text-ink-600 hover:border-ink-300 disabled:opacity-60">
            Chased again
          </button>
        </>
      ) : null}
    </div>
  );
}
