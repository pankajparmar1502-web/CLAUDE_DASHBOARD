"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { AlarmClock, Check, Copy, Ticket } from "lucide-react";
import { Card, CardBody, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { rupees } from "@/lib/utils";
import {
  raiseTicketBatch, setTicketIdForOrders, logFollowUpMany,
} from "@/lib/ticket-actions";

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
  /** The stable name of the claim, which is how a merged ticket is found again. */
  claimKey: string;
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

/** How many orders go on one ticket before it gets unwieldy to file. */
const BATCH_MAX = 50;

type Batch = { account: string; platform: string; firm: string; rows: TicketRow[]; money: number };

/**
 * The marketplace answers a run of identical claims on one account with a
 * single ticket number, so the orders are gathered per account rather than
 * offered one at a time.
 */
function batchesOf(rows: TicketRow[]): Batch[] {
  const out: Batch[] = [];
  for (const r of rows) {
    let b = out.find((x) => x.account === r.account);
    if (!b) {
      b = { account: r.account, platform: r.platform, firm: r.firm, rows: [], money: 0 };
      out.push(b);
    }
    b.rows.push(r);
    b.money += r.excess;
  }
  out.sort((a, b) => Math.abs(b.money) - Math.abs(a.money) || b.rows.length - a.rows.length);
  return out;
}

/** The one title every order in a batch is filed under. */
function batchTitle(group: Group, b: Batch, n: number): string {
  const many = `${n} order${n === 1 ? "" : "s"}`;
  return group.key === "High risk"
    ? `Risky orders held for confirmation — ${many} (${b.account})`
    : `${group.label} overcharged on ${many} — ${b.account}`;
}

function batchBody(group: Group, b: Batch, rows: TicketRow[]): string {
  const head = [
    `Seller: ${b.firm}`,
    `Platform: ${b.platform}`,
    group.key === "High risk"
      ? `${rows.length} orders flagged before dispatch. Please confirm each with the buyer.`
      : `${rows.length} orders charged above your published rate card. Total claimed: ${rupees(rows.reduce((t, r) => t + r.excess, 0))}.`,
    "",
    "Orders:",
  ];
  const lines = rows.map((r) => (group.key === "High risk"
    ? `${r.ref} | ${r.sku} | ${r.reasons.join("; ") || "flagged before dispatch"}`
    : `${r.ref} | ${r.sku} | card ${rupees(r.expected)} | charged ${rupees(r.charged)} | claim ${rupees(r.excess)}`));
  return [...head, ...lines].join("\n");
}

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

            <div className="space-y-4">
              {batchesOf(shown).map((b) => (
                <div key={b.account} className="rounded-card border border-ink-200 bg-white">
                  <BatchState group={group} batch={b} />
                  <ul className="space-y-2 px-3 pb-3">
                    {b.rows.slice(0, 100).map((r) => (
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
                  {b.rows.length > 100 ? (
                    <p className="px-3 pb-3 text-[12px] text-ink-400">
                      Showing the first 100 of {b.rows.length.toLocaleString("en-IN")} on this account.
                      Search to narrow it.
                    </p>
                  ) : null}
                </div>
              ))}
            </div>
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
 * The header of one account's batch, and the one action that covers all of
 * its orders: raise them together, then record the single number the
 * marketplace gives back against every one of them.
 */
function BatchState({ group, batch }: { group: Group; batch: Batch }) {
  const router = useRouter();
  const [value, setValue] = useState("");
  const [showing, setShowing] = useState(false);
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);

  const fresh = batch.rows.filter((r) => !r.ticket && (r.kind === "fee" || r.sameDay));
  const waiting = batch.rows.filter((r) => r.ticket && !r.ticket.ticket_id);
  const filed = batch.rows.filter((r) => r.ticket?.ticket_id);
  const stale = batch.rows.filter((r) => !r.ticket && r.kind === "risk" && !r.sameDay);

  const take = fresh.slice(0, BATCH_MAX);

  // The text has to stay reachable after the orders are recorded: that is the
  // moment it is needed, because the ticket is filed on the marketplace next.
  const covered = take.length ? take : waiting.length ? waiting : filed;
  const title = batchTitle(group, batch, covered.length);
  const numbers = [...new Set(filed.map((r) => r.ticket!.ticket_id!))];

  // How long the oldest claim in this batch has gone unanswered, which is the
  // only thing that says whether chasing is overdue.
  const since = filed
    .map((r) => r.ticket!.followed_up_at ?? r.ticket!.ticket_date)
    .filter((d): d is string => !!d).sort()[0];
  const chasedFor = since
    ? Math.floor((Date.now() - new Date(since).getTime()) / 86_400_000)
    : null;

  async function run(fn: () => Promise<{ ok: boolean; message: string }>) {
    setBusy(true); setProblem(null); setNote(null);
    const res = await fn();
    setBusy(false);
    if (!res.ok) { setProblem(res.message); return; }
    setValue("");
    setNote(res.message);
    setTimeout(() => setNote(null), 4000);
    router.refresh();
  }

  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-ink-100 px-3 py-2.5">
      <span className="text-[13px] font-medium text-ink-900">{batch.account}</span>
      <span className="text-[12px] text-ink-500">
        {batch.rows.length.toLocaleString("en-IN")} order{batch.rows.length === 1 ? "" : "s"}
        {group.key === "High risk" ? null : <> &middot; <span className="tabular font-semibold text-danger">{rupees(batch.money)}</span> to claim</>}
      </span>

      <div className="ml-auto flex flex-wrap items-center gap-2">
        {numbers.length ? (
          <span className="inline-flex items-center gap-1.5 rounded-input bg-ok-50 px-2 py-1 text-[12px] font-medium text-ok">
            <Check className="h-3.5 w-3.5" strokeWidth={2} />
            Raised &middot; {numbers.join(", ")}
            <span className="font-normal text-ink-500">({filed.length})</span>
          </span>
        ) : null}

        {waiting.length ? (
          <>
            <span className="text-[12px] text-ink-500">
              Filed on the marketplace? Put its number here:
            </span>
            <Input value={value} onChange={(e) => setValue(e.target.value)}
              placeholder="e.g. 1234567890"
              className="h-8 w-60 text-[13px]" />
            <button type="button" disabled={busy || !value.trim()}
              onClick={() => void run(() => setTicketIdForOrders(
                waiting.map((r) => r.ref), batch.rows[0]!.claimKey, value,
              ))}
              className="rounded-input bg-ink-900 px-2.5 py-1 text-[12px] font-medium text-white disabled:opacity-40">
              {busy ? "Saving\u2026" : `Save for ${waiting.length}`}
            </button>
          </>
        ) : null}

        {group.chase && filed.length ? (
          <>
            <span className="text-[12px] text-ink-500">
              {chasedFor === null ? null : <>waiting {chasedFor} day{chasedFor === 1 ? "" : "s"}</>}
            </span>
            <button type="button" disabled={busy}
              onClick={() => void run(() => logFollowUpMany(filed.map((r) => r.ticket!.id)))}
              className="rounded-input border border-ink-200 px-2.5 py-1 text-[12px] text-ink-600 hover:border-ink-300 disabled:opacity-40">
              Chased again
            </button>
          </>
        ) : null}

        {covered.length ? (
          <button type="button" onClick={() => setShowing(!showing)}
            className="rounded-input border border-ink-200 px-2.5 py-1 text-[12px] text-ink-600 hover:border-ink-300">
            {showing ? "Hide ticket" : "See ticket"}
          </button>
        ) : null}

        {covered.length ? (
          <button type="button"
            onClick={() => {
              void navigator.clipboard?.writeText(`${title}\n\n${batchBody(group, batch, covered)}`)
                .then(() => { setCopied(true); setTimeout(() => setCopied(false), 1600); })
                .catch(() => { setShowing(true); });
            }}
            className="inline-flex items-center gap-1 rounded-input border border-ink-200 px-2.5 py-1 text-[12px] text-ink-600 hover:border-ink-300">
            {copied
              ? <><Check className="h-3.5 w-3.5 text-ok" strokeWidth={2} />Copied</>
              : <><Copy className="h-3.5 w-3.5" strokeWidth={1.75} />Copy all {covered.length}</>}
          </button>
        ) : null}

        {take.length ? (
          <button type="button" disabled={busy}
            onClick={() => void run(() => raiseTicketBatch({
              platform: batch.platform, seller: batch.firm,
              kind: group.key === "High risk" ? "risk" : "fee_overcharge",
              issue: batchTitle(group, batch, take.length), note: batchBody(group, batch, take),
              orders: take.map((r) => r.ref),
              claimKey: batch.rows[0]!.claimKey,
            }))}
            className="inline-flex items-center gap-1.5 rounded-input border border-ink-200 bg-white px-2.5 py-1 text-[12px] font-medium text-ink-700 hover:border-ink-300 disabled:opacity-40">
            <Ticket className="h-3.5 w-3.5" strokeWidth={1.75} />
            {busy ? "Working\u2026" : `Raise one ticket for ${take.length}`}
          </button>
        ) : null}

        {stale.length ? (
          <span className="inline-flex items-center gap-1 text-[12px] text-ink-400">
            <AlarmClock className="h-3.5 w-3.5" strokeWidth={1.75} />
            {stale.length} past the same-day window
          </span>
        ) : null}
      </div>

      {showing ? (
        <div className="w-full rounded-card border border-ink-200 bg-paper px-3 py-2">
          <div className="mb-1 flex items-center gap-1.5 text-[11px] uppercase tracking-wider text-ink-500">
            <Ticket className="h-3.5 w-3.5" strokeWidth={1.75} />
            One ticket, {covered.length} order{covered.length === 1 ? "" : "s"}
          </div>
          <p className="text-[13px] font-medium text-ink-900">{title}</p>
          <pre className="mt-1 max-h-72 overflow-auto whitespace-pre-wrap font-sans text-[12px] leading-relaxed text-ink-600">
            {batchBody(group, batch, covered)}
          </pre>
        </div>
      ) : null}

      {fresh.length > BATCH_MAX ? (
        <p className="w-full text-[12px] text-ink-400">
          {BATCH_MAX} go on this ticket. Raise again for the remaining {fresh.length - BATCH_MAX}.
        </p>
      ) : null}
      {note ? <p className="w-full text-[12px] text-ok">{note}</p> : null}
      {problem ? <p className="w-full text-[12px] text-danger">{problem}</p> : null}
    </div>
  );
}
