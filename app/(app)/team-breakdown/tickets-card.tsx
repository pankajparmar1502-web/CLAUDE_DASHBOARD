"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { AlarmClock, Check, Copy, Download, Send, Ticket } from "lucide-react";
import { Card, CardBody, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { pushOpenTickets } from "./actions";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { rupees } from "@/lib/utils";
import { TICKET_OWNERS } from "@/lib/team";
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
  /** fee: overcharged by the marketplace. risk: flagged before dispatch.
   *  claim: came back damaged, short, or the wrong thing. */
  kind: "fee" | "risk" | "claim";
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
  /** The parcel's own weight in kilos, where the settlement recorded it. */
  deadWeight?: number | null;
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

type Group = {
  key: string; label: string; rows: TicketRow[]; money: number; chase: boolean;
  /** Who raises this kind of ticket. */
  owner: string | null;
};

/*
 * How many orders go on one ticket.
 *
 * Fifty is only a default, not a marketplace rule: it keeps the pasted list
 * short enough to read. With hundreds of identical claims, filing fifty at a
 * time is its own day's work, so the size can be raised — the cost is a very
 * long description box, which some marketplace forms cut off.
 */
const BATCH_SIZES = [50, 200, 500, 0] as const;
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
  // What still needs doing comes first; what is already filed sinks, so an
  // old order that was raised weeks ago is not mistaken for today's work.
  for (const b of out) b.rows.sort((x, y) => Number(!!x.ticket) - Number(!!y.ticket));
  out.sort((a, b) => Math.abs(b.money) - Math.abs(a.money) || b.rows.length - a.rows.length);
  return out;
}

/**
 * The marketplace's form has three boxes, not one: a subject, a description,
 * and a list of order ids it turns into chips. One button for the lot would
 * mean splitting the text by hand at every ticket, so each box gets its own.
 */
const COPY_FIELDS: {
  id: string;
  label: (n: number) => string;
  of: (g: Group, b: Batch, rows: TicketRow[], title: string) => string;
}[] = [
  { id: "subject", label: () => "Subject", of: (_g, _b, _r, title) => title },
  { id: "body", label: () => "Description", of: (g, b, rows) => batchBody(g, b, rows) },
  {
    // One per line, not comma-separated: the form takes a spreadsheet of ids,
    // and a column pastes straight into one.
    id: "ids",
    label: (n) => `${n} order ID${n === 1 ? "" : "s"}`,
    of: (_g, _b, rows) => rows.map((r) => r.ref).join("\n"),
  },
];

/** The subject line of the dispute. */
function batchTitle(group: Group, b: Batch, rows: TicketRow[]): string {
  const n = rows.length;
  const total = rows.reduce((t, r) => t + r.excess, 0);
  if (group.key === "High risk") {
    return `Urgent Request for Verification of ${n} Suspicious Order${n === 1 ? "" : "s"} `
      + `and Duplicate Shipment References | Seller Account: ${b.firm}`;
  }
  if (group.key === "Return claim") {
    return `Claim for ${n} Returned Order${n === 1 ? "" : "s"} Received Damaged, Short or Incorrect `
      + `| Total Claim ${rupees(total)} | Seller Account: ${b.firm}`;
  }
  return `Formal Dispute \u2013 Excess ${group.label} Charges on ${n} Order${n === 1 ? "" : "s"} `
    + `| Total Refund Claim ${rupees(total)} | ${b.firm}`;
}

/**
 * The marketplace must not be shown how we score an order: the weights are
 * ours, they invite an argument about our method rather than about the order,
 * and a number beside a reason reads as an accusation. Only the observation
 * itself goes out.
 */
function withoutScore(reason: string): string {
  return reason.replace(/\s*\(\+\d+\)\s*/g, "").trim();
}

/** The patterns, named the way an investigator would, worst first. */
const OBSERVATIONS: { test: RegExp; says: string }[] = [
  { test: /different PDFs?/i, says: "Certain Order IDs appearing in multiple downloaded shipping label PDFs." },
  { test: /tracking numbers?/i, says: "Certain Order IDs appearing against multiple tracking numbers." },
  { test: /same\/similar address/i, says: "Multiple orders placed for the same or identical products at the same or similar delivery addresses." },
  { test: /COD orders to this address/i, says: "Multiple COD orders associated with the same or similar delivery addresses." },
  { test: /Same product ordered/i, says: "Repeated booking patterns involving identical products across different order dates." },
  { test: /full name/i, says: "Repeated orders placed under identical or similar customer details." },
  { test: /Quantity/i, says: "Unusually high quantities in certain orders compared to their individual order values." },
];

/** 07 Dec, for a list where the date matters but the year does not. */
function shortDay(iso: string): string {
  const d = new Date(`${iso}T00:00:00+05:30`);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString("en-IN", { day: "2-digit", month: "short", timeZone: "Asia/Kolkata" });
}

/** 13 November 2026, the way a support agent expects to read a date. */
function longDay(iso: string): string {
  const d = new Date(`${iso}T00:00:00+05:30`);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString("en-IN", { day: "2-digit", month: "long", year: "numeric", timeZone: "Asia/Kolkata" });
}

/**
 * The letter itself.
 *
 * A bare list of numbers gets a generic reply, so the body states what was
 * compared, shows the working order by order, totals it, and asks for a
 * specific action. It is written to be sent as it stands.
 */
function batchBody(group: Group, b: Batch, rows: TicketRow[]): string {
  const out: string[] = [];
  const n = rows.length;
  const many = `${n} order${n === 1 ? "" : "s"}`;

  out.push(`Dear ${b.platform} Seller Support Team,`, "");

  if (group.key === "High risk") {
    const seen = OBSERVATIONS.filter((o) => rows.some((r) => r.reasons.some((w) => o.test.test(w))));

    out.push(
      `We would like to bring to your attention ${many} received on our seller account ${b.firm} that require further verification before dispatch.`,
      "",
      "During our internal order processing and verification procedures, we observed certain unusual booking and shipment-related patterns across these orders.",
      "",
      "The observations include:",
      "",
      ...seen.map((o, i) => `${i + 1}. ${o.says}`),
      "",
      "These observations have raised concerns regarding possible duplicate bookings, shipment duplication and the authenticity of certain orders. We are reporting these cases proactively before dispatch to request " + b.platform + "'s intervention.",
      "",
      "Our Requests", "",
      "1. Order Verification",
      `Please investigate all ${n} Order IDs listed below and verify their authenticity through the available buyer verification mechanisms.`,
      "",
      "2. Duplicate Shipment Investigation",
      "Please investigate cases where the same Order ID appears in multiple shipping label PDFs or is associated with multiple tracking numbers. We request confirmation of whether these instances are genuine system-generated records, technical duplication or any other shipment-related discrepancy.",
      "",
      "3. Buyer and Address Verification",
      "Please review repeated orders associated with identical or similar delivery addresses and customer details, particularly where multiple COD bookings are involved.",
      "",
      "4. Order-wise Written Confirmation",
      "Please provide an order-wise investigation report indicating the verification status and any duplicate shipment discrepancies identified.",
      "",
      "5. Seller Protection",
      "Since these concerns are being formally reported before dispatch, we request that this ticket reference be considered in any future investigation involving confirmed fraudulent bookings, duplicate shipments or related financial losses, subject to applicable seller protection policies.",
      "",
      "Order Details", "",
    );

    rows.forEach((r, i) => {
      out.push(
        `${i + 1}. Order ID: ${r.ref}`,
        ...(r.itemRef && r.itemRef !== r.ref ? [`   Order Item ID: ${r.itemRef}`] : []),
        `   SKU: ${r.sku}`,
        `   Order Value: ${rupees(r.value)}`,
        `   Order Date: ${longDay(r.day)}`,
        `   Observations: ${r.reasons.map(withoutScore).filter(Boolean).join("; ") || "requires verification"}`,
        "",
      );
    });

    out.push(
      "Please review each order individually rather than treating this as a general complaint.",
      "",
      "We are committed to fulfilling genuine customer orders and following your seller policies. Our intention is to prevent potential duplicate shipments, fraudulent bookings, unnecessary logistics costs and avoidable seller losses.",
      "",
      "We request urgent escalation of this matter to the concerned Seller Risk Management, Logistics and Order Verification teams. Kindly provide a proper written response addressing the concerns raised above.",
      "",
      "Regards,",
      `${b.firm} Seller Account`,
      `Total Orders Reported: ${n}`,
    );
    return out.join("\n");
  }

  if (group.key === "Return claim") {
    const total = rows.reduce((t, r) => t + r.excess, 0);
    out.push(
      `We are raising a claim for ${many} returned to our seller account ${b.firm} in a condition in which they cannot be sold again.`,
      "",
      "Each parcel below was opened and checked on receipt, and its condition recorded at that time.",
      "",
      "Returned orders.", "",
    );
    rows.forEach((r, i) => {
      out.push(
        `${i + 1}. Order ID: ${r.ref}`,
        ...(r.itemRef ? [`   Return AWB: ${r.itemRef}`] : []),
        `   SKU: ${r.sku}`,
        `   Condition on receipt: ${r.category || "not sellable"}`,
        `   Order Value: ${rupees(r.value)}`,
        `   Returned on: ${longDay(r.day)}`,
        "",
      );
    });
    out.push(
      "Our Request", "",
      `1. Investigate each of these ${n} returns and the condition in which the goods reached us.`,
      "2. Confirm in writing the outcome for each order.",
      `3. Reimburse the value of the goods that cannot be resold, ${rupees(total)} in total, to our upcoming settlement.`,
      "",
      "We are reporting these on receipt, with the condition recorded at the time of opening, so that each case can be verified.",
      "",
      "Regards,",
      `${b.firm} Seller Account`,
      `Total Claimed: ${rupees(total)}`,
    );
    return out.join("\n");
  }

  const cardTotal = rows.reduce((t, r) => t + r.expected, 0);
  const paidTotal = rows.reduce((t, r) => t + r.charged, 0);
  const excessTotal = rows.reduce((t, r) => t + r.excess, 0);
  const fee = group.label.toLowerCase();

  out.push(
    `We are raising a formal dispute regarding excess ${fee} deductions from our seller account ${b.firm}.`,
    "",
    `We have conducted an order-wise audit by comparing the actual ${fee} charges deducted in our settlement statements against the published ${b.platform} rate card applicable to each product category, shipment weight, order value and shipping zone.`,
    "",
    `During this audit, we identified discrepancies in the following ${many}.`,
    "",
  );

  rows.forEach((r, i) => {
    out.push(
      `${i + 1}. Order ID: ${r.ref}`,
      ...(r.itemRef && r.itemRef !== r.ref ? [`   Order Item ID: ${r.itemRef}`] : []),
      `   SKU: ${r.sku}`,
      ...(r.category ? [`   Sub-category: ${r.category}`] : []),
      `   Settlement Date: ${longDay(r.day)}`,
      ...(r.weight ? [`   Shipment Weight: ${r.weight.toFixed(2)} KG`] : []),
      ...(r.zone ? [`   Shipping Zone: ${r.zone}`] : []),
      ...(r.value ? [`   Order Value: ${rupees(r.value)}`] : []),
      ...(r.slab ? [`   Applicable Rate Card Slab: ${r.slab}`] : []),
      `   Applicable Rate Card Charge: ${rupees(r.expected)}`,
      `   Actual ${group.label} Charge: ${rupees(r.charged)}`,
      `   Excess Deduction: ${rupees(r.excess)}`,
      "",
    );
  });

  out.push(
    "Consolidated Financial Summary", "",
    `Total Published Rate Card Charges: ${rupees(cardTotal)}`,
    `Total Actual ${group.label} Charges: ${rupees(paidTotal)}`,
    `Total Excess Charges: ${rupees(excessTotal)}`,
    `Total Disputed Orders: ${n}`,
    "",
    "Our Request", "",
    `We request ${b.platform} to:`,
    "",
    `1. Perform a detailed investigation of all ${n} ${fee} transaction${n === 1 ? "" : "s"} listed above.`,
    "2. Verify the applicable rate card against the actual chargeable weight, category, order value and shipping zone.",
    `3. Explain why the ${fee} charges are substantially higher than the published applicable rates.`,
    "4. Provide a detailed order-wise breakup of all additional charges, surcharges or adjustments, if any.",
    `5. Reverse the incorrectly deducted amount of ${rupees(excessTotal)} and credit it to our upcoming seller settlement.`,
    "",
    "These discrepancies have been identified through a detailed comparison of your published rate card against our actual settlement deductions.",
    "",
    "Please escalate this case to the concerned Finance and Logistics Rate Card Audit Team instead of providing a generic system-generated response. We request a proper written explanation and resolution for every order listed.",
    "",
    "Regards,",
    `${b.firm} Seller Account`,
    `Total Refund Requested: ${rupees(excessTotal)}`,
  );
  return out.join("\n");
}

/** Where each kind of proof for a SKU lives, for the claim sheet. */
export type Evidence = { sku: string; kind: string; url: string };

export function TicketsCard({ rows, missed, evidence = [] }: {
  rows: TicketRow[]; missed: number; evidence?: Evidence[];
}) {
  const [open, setOpen] = useState<string | null>(null);
  const [pushing, setPushing] = useState(false);
  const [pushed, setPushed] = useState<string | null>(null);
  const [who, setWho] = useState("");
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
      g = { key, label: key, rows: [], money: 0, chase: r.kind !== "risk", owner: TICKET_OWNERS[key] ?? null };
      groups.push(g);
    }
    g.rows.push(r);
    g.money += r.excess;
  }
  groups.sort((a, b) => Math.abs(b.money) - Math.abs(a.money) || b.rows.length - a.rows.length);

  // Whose work this is. With a name picked, the groups that belong to anyone
  // else are out of the way entirely rather than greyed out.
  const owners = [...new Set(Object.values(TICKET_OWNERS))].sort();
  const mine = who ? groups.filter((g) => g.owner === who) : groups;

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
        {/* The morning round sends a few a day. This is for clearing the
            backlog in one go. */}
        <Button
          size="sm"
          disabled={pushing}
          title="Send every open ticket that has no number to whoever owns it"
          onClick={async () => {
            setPushing(true);
            try { setPushed((await pushOpenTickets()).message); }
            finally { setPushing(false); }
          }}
        >
          <Send className={`h-4 w-4 ${pushing ? "animate-pulse" : ""}`} strokeWidth={1.75} />
          {pushing ? "Sending…" : "Send on Telegram"}
        </Button>
      </CardHeader>
      {pushed ? (
        <div className="mx-5 mt-3 rounded-card bg-ok-bg px-3 py-2 text-[13px] text-ok">{pushed}</div>
      ) : null}

      <CardBody>
        <div className="mb-3 flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] uppercase tracking-wider text-ink-500">Whose work</span>
          <button type="button" onClick={() => { setWho(""); setOpen(null); }}
            className={[
              "rounded-input border px-2.5 py-1 text-[12px] font-medium transition-colors",
              who ? "border-ink-200 bg-white text-ink-600 hover:border-ink-300" : "border-transparent bg-ink-900 text-white",
            ].join(" ")}>
            Everyone
          </button>
          {owners.map((o) => (
            <button key={o} type="button" onClick={() => { setWho(who === o ? "" : o); setOpen(null); }}
              className={[
                "rounded-input border px-2.5 py-1 text-[12px] font-medium transition-colors",
                who === o ? "border-transparent bg-ink-900 text-white" : "border-ink-200 bg-white text-ink-600 hover:border-ink-300",
              ].join(" ")}>
              {o}
            </button>
          ))}
        </div>

        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {mine.map((g) => {
            // The headline is how many orders the group holds; what can be
            // acted on today is a smaller number, and saying only that made a
            // group of 62 read as empty.
            const done = g.rows.filter((r) => r.ticket).length;
            const pending = g.rows.filter((r) => !r.ticket && (g.chase || r.sameDay)).length;
            return (
              <button key={g.key} type="button"
                onClick={() => { setOpen(open === g.key ? null : g.key); setQuery(""); }}
                className={[
                  "rounded-card border p-3 text-left transition-colors",
                  open === g.key ? "border-brand-400 bg-brand-50" : "border-ink-200 bg-white hover:border-ink-300",
                ].join(" ")}>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-semibold uppercase tracking-[0.07em] text-ink-500">{g.label}</span>
                  {g.owner ? <span className="text-[11px] font-medium text-brand-700">{g.owner}</span> : null}
                </div>
                <div className="tabular mt-1 text-[22px] font-semibold leading-none text-ink-900">
                  {g.rows.length.toLocaleString("en-IN")}
                </div>
                <div className="mt-1 text-[11px] text-ink-500">
                  {pending.toLocaleString("en-IN")} {g.chase ? "to raise" : "to raise today"}
                  {done ? <> &middot; {done.toLocaleString("en-IN")} done</> : null}
                  {g.chase ? <> &middot; {rupees(g.money)} claimed</> : null}
                </div>
                {/* Missed orders are flagged ones whose day has passed, so the
                    figure belongs to this card rather than standing alone. */}
                {g.key === "High risk" && missed > 0 ? (
                  <div className="mt-1.5 flex items-center gap-1.5 border-t border-ink-100 pt-1.5 text-[11px] text-danger">
                    <AlarmClock className="h-3.5 w-3.5" strokeWidth={1.75} />
                    <span className="tabular font-semibold">{missed.toLocaleString("en-IN")}</span>
                    <span className="text-ink-500">missed — past their day</span>
                  </div>
                ) : null}
              </button>
            );
          })}

        </div>

        {!mine.length ? (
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

            <FollowUp rows={shown.filter((r) => r.ticket)} />

            <div className="space-y-4">
              {/* A batch whose every order is raised and numbered has nothing
                  left to do here: it lives in the follow-up list above. */}
              {batchesOf(shown)
                .filter((b) => b.rows.some((r) => !r.ticket?.ticket_id))
                .map((b) => (
                <div key={b.account} className="rounded-card border border-ink-200 bg-white">
                  <BatchState group={group} batch={b} evidence={evidence} />
                  <ul className="space-y-2 px-3 pb-3">
                    {b.rows.filter((r) => !r.ticket).slice(0, 100).map((r) => (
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
                    {r.day ? <span className="text-[12px] text-ink-400">{shortDay(r.day)}</span> : null}
                    {r.ticket ? (
                      <span className="inline-flex items-center gap-1 rounded-input bg-ok-50 px-1.5 py-0.5 text-[11px] font-medium text-ok">
                        <Check className="h-3 w-3" strokeWidth={2} />
                        {r.ticket.ticket_id ? `Raised · ${r.ticket.ticket_id}` : "Recorded"}
                      </span>
                    ) : null}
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
/**
 * Tickets already with the marketplace.
 *
 * Once a ticket carries an order, nothing more is done to that order here, so
 * it leaves the working list: what remains to be done is chasing the ticket
 * itself. Orders are gathered under their ticket number, which is what the
 * marketplace answers against, and the oldest sits at the top because that is
 * the one going cold.
 */
function FollowUp({ rows }: { rows: TicketRow[] }) {
  const byTicket = new Map<string, { id: string; ticket: RaisedTicket; rows: TicketRow[] }>();
  for (const r of rows) {
    if (!r.ticket) continue;
    // Orders recorded before a number was saved are held together under the
    // row that carries them, so they are not lost waiting for a number.
    const key = r.ticket.ticket_id ?? `pending:${r.ticket.id}`;
    const at = byTicket.get(key) ?? { id: key, ticket: r.ticket, rows: [] };
    at.rows.push(r);
    byTicket.set(key, at);
  }
  if (!byTicket.size) return null;

  const tickets = [...byTicket.values()].sort((a, b) =>
    (a.ticket.ticket_date ?? "").localeCompare(b.ticket.ticket_date ?? ""));

  const today = new Date();
  const ageOf = (day: string | null) => {
    if (!day) return null;
    return Math.round((today.getTime() - new Date(`${day}T00:00:00+05:30`).getTime()) / 86400000);
  };

  return (
    <div className="mb-4 rounded-card border border-ink-200 bg-paper">
      <div className="flex flex-wrap items-center gap-2 border-b border-ink-100 px-3 py-2">
        <span className="text-[13px] font-medium text-ink-900">Raised — follow up</span>
        <Badge>{tickets.length} ticket{tickets.length === 1 ? "" : "s"}</Badge>
        <span className="ml-auto text-[12px] text-ink-500">
          {rows.length} order{rows.length === 1 ? "" : "s"} on them
        </span>
      </div>
      <ul className="divide-y divide-ink-100">
        {tickets.map((t) => {
          const money = t.rows.reduce((a, r) => a + (r.excess || 0), 0);
          const age = ageOf(t.ticket.ticket_date);
          const numbered = !!t.ticket.ticket_id;
          return (
            <li key={t.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2">
              <span className={`sku text-[13px] font-medium ${numbered ? "text-ink-900" : "text-warn"}`}>
                {t.ticket.ticket_id ?? "No number saved yet"}
              </span>
              <span className="text-[12px] text-ink-600">
                {t.rows.length} order{t.rows.length === 1 ? "" : "s"}
              </span>
              {money > 0 ? (
                <span className="tabular text-[12px] text-ink-700">{rupees(money)}</span>
              ) : null}
              <span className="text-[12px] text-ink-500">{t.rows[0]?.account}</span>
              {age !== null ? (
                <span className={`ml-auto text-[12px] ${age >= 7 ? "text-warn" : "text-ink-400"}`}>
                  {age === 0 ? "raised today" : `${age} day${age === 1 ? "" : "s"} old`}
                  {t.ticket.followup_count > 0 ? ` · chased ${t.ticket.followup_count}×` : ""}
                </span>
              ) : null}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** A file the browser makes and hands over, with no round trip to the server. */
function save(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url; a.download = name; a.click();
  URL.revokeObjectURL(url);
}

/** A cell that survives a comma, a quote or a line break inside it. */
const cell = (v: string | number | null | undefined) => {
  const s = String(v ?? "");
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

/** Just the order numbers, in the shape the marketplace's upload expects. */
function downloadIds(rows: TicketRow[]) {
  save("entities.csv", ["Order ID", ...rows.map((r) => r.ref)].join("\r\n") + "\r\n");
}

/**
 * The marketplace's own correction sheet, filled and handed over.
 *
 * It is built on the server because it is their workbook, pictures and all,
 * with only the rows replaced: rebuilding it here would lose the sample
 * photographs that tell the warehouse how to shoot each measurement.
 */
async function downloadLbhw(
  rows: TicketRow[], evidence: Evidence[], fail: (m: string) => void,
) {
  const by = new Map<string, Record<string, string>>();
  for (const e of evidence) {
    const at = by.get(e.sku) ?? {};
    at[e.kind] = e.url;
    by.set(e.sku, at);
  }

  const res = await fetch("/api/claims/lbhw", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      rows: rows.map((r) => {
        const proof = by.get(r.sku) ?? {};
        return {
          orderId: r.ref, sku: r.sku,
          grams: r.deadWeight ? Math.round(r.deadWeight * 1000) : null,
          length: proof.LENGTH ?? "", width: proof.WIDTH ?? "",
          height: proof.HEIGHT ?? "", weight: proof.WEIGHT ?? "",
        };
      }),
    }),
  });
  if (!res.ok) {
    // A silent no-op reads as "the button is broken", so say what went wrong.
    const body = await res.json().catch(() => null);
    fail((body as { message?: string } | null)?.message
      ?? `Could not build the sheet (${res.status}).`);
    return;
  }

  const url = URL.createObjectURL(await res.blob());
  const a = document.createElement("a");
  a.href = url; a.download = "Reverse Shipment LBHW correction.xlsx"; a.click();
  URL.revokeObjectURL(url);
}

function BatchState({ group, batch, evidence }: { group: Group; batch: Batch; evidence: Evidence[] }) {
  const router = useRouter();
  const [value, setValue] = useState("");
  const [showing, setShowing] = useState(false);
  const [copied, setCopied] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [size, setSize] = useState<number>(BATCH_MAX);

  const fresh = batch.rows.filter((r) => !r.ticket && (r.kind === "fee" || r.sameDay));
  const waiting = batch.rows.filter((r) => r.ticket && !r.ticket.ticket_id);
  const filed = batch.rows.filter((r) => r.ticket?.ticket_id);
  const stale = batch.rows.filter((r) => !r.ticket && r.kind === "risk" && !r.sameDay);

  const take = size === 0 ? fresh : fresh.slice(0, size);

  // The text has to stay reachable after the orders are recorded: that is the
  // moment it is needed, because the ticket is filed on the marketplace next.
  const covered = take.length ? take : waiting.length ? waiting : filed;
  const title = batchTitle(group, batch, covered);
  const numbers = [...new Set(filed.map((r) => r.ticket!.ticket_id!))];

  // How long the oldest claim in this batch has gone unanswered, which is the
  // only thing that says whether chasing is overdue.
  const since = filed
    .map((r) => r.ticket!.followed_up_at ?? r.ticket!.ticket_date)
    .filter((d): d is string => !!d).sort()[0];
  const chasedFor = since
    ? Math.floor((Date.now() - new Date(since).getTime()) / 86_400_000)
    : null;

  /**
   * The orders this number will be written against. Someone who files the
   * ticket on the marketplace first and comes back with the number should not
   * have to press Raise beforehand, so an un-recorded batch is recorded here
   * and numbered in the same step.
   */
  const numbering = waiting.length ? waiting : take;

  async function saveNumber(): Promise<{ ok: boolean; message: string }> {
    const claimKey = batch.rows[0]!.claimKey;
    if (!waiting.length) {
      const first = await raiseTicketBatch({
        platform: batch.platform, seller: batch.firm,
        kind: group.key === "High risk" ? "risk" : "fee_overcharge",
        issue: batchTitle(group, batch, take), note: batchBody(group, batch, take),
        orders: take.map((r) => r.ref), claimKey,
      });
      if (!first.ok) return first;
    }
    return setTicketIdForOrders(numbering.map((r) => r.ref), claimKey, value);
  }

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

        {numbering.length ? (
          <>
            <span className="text-[12px] text-ink-500">
              Filed on the marketplace? Put its number here:
            </span>
            <Input value={value} onChange={(e) => setValue(e.target.value)}
              placeholder="e.g. 1234567890"
              className="h-8 w-60 text-[13px]" />
            <button type="button" disabled={busy || !value.trim()}
              onClick={() => void run(saveNumber)}
              className="rounded-input bg-ink-900 px-2.5 py-1 text-[12px] font-medium text-white disabled:opacity-40">
              {busy ? "Saving\u2026" : `Save for ${numbering.length}`}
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
          <span className="inline-flex items-center gap-1">
            {COPY_FIELDS.map((f) => (
              <button key={f.id} type="button"
                onClick={() => {
                  void navigator.clipboard?.writeText(f.of(group, batch, covered, title))
                    .then(() => { setCopied(f.id); setTimeout(() => setCopied(null), 1600); })
                    .catch(() => { setShowing(true); });
                }}
                className="inline-flex items-center gap-1 rounded-input border border-ink-200 px-2 py-1 text-[12px] text-ink-600 hover:border-ink-300">
                {copied === f.id
                  ? <><Check className="h-3.5 w-3.5 text-ok" strokeWidth={2} />Copied</>
                  : <><Copy className="h-3.5 w-3.5" strokeWidth={1.75} />{f.label(covered.length)}</>}
              </button>
            ))}
          </span>
        ) : null}

        {take.length ? (
          <button type="button" disabled={busy}
            onClick={() => void run(() => raiseTicketBatch({
              platform: batch.platform, seller: batch.firm,
              kind: group.key === "High risk" ? "risk" : "fee_overcharge",
              issue: batchTitle(group, batch, take), note: batchBody(group, batch, take),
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
          <div className="mt-2 border-t border-ink-100 pt-2">
            <div className="mb-1 text-[11px] uppercase tracking-wider text-ink-500">
              Order IDs, one per line
            </div>
            <pre className="max-h-32 overflow-auto whitespace-pre font-sans text-[12px] text-ink-600">
              {covered.map((r) => r.ref).join("\n")}
            </pre>
          </div>
        </div>
      ) : null}

      {/* A weight claim is refused without photographs, so the marketplace's
          own correction sheet comes filled in, links and all. */}
      {batch.rows.some((r) => r.claimKey === "reverse_shipping") ? (
        <button type="button" onClick={() => void downloadLbhw(take, evidence, setProblem)} disabled={busy}
          className="inline-flex items-center gap-1.5 rounded-md border border-ink-200 px-2 py-1 text-[11.5px] font-medium text-ink-700 transition-colors hover:border-ink-300 hover:bg-ink-50 disabled:opacity-50">
          <Download className="h-3.5 w-3.5" strokeWidth={1.75} />
          LBHW sheet
        </button>
      ) : (
        <button type="button" onClick={() => downloadIds(take)}
          className="inline-flex items-center gap-1.5 rounded-md border border-ink-200 px-2 py-1 text-[11.5px] font-medium text-ink-700 transition-colors hover:border-ink-300 hover:bg-ink-50">
          <Download className="h-3.5 w-3.5" strokeWidth={1.75} />
          Order IDs file
        </button>
      )}

      {fresh.length > BATCH_SIZES[0] ? (
        <div className="flex w-full flex-wrap items-center gap-1.5 text-[12px] text-ink-500">
          <span>Orders on this ticket:</span>
          {BATCH_SIZES.map((v) => (
            <button key={v} type="button" onClick={() => setSize(v)} disabled={busy}
              className={`rounded-md px-2 py-0.5 font-medium transition-colors ${
                size === v ? "bg-brand-700 text-white" : "text-ink-600 hover:bg-ink-100"}`}>
              {v === 0 ? `All ${fresh.length}` : v}
            </button>
          ))}
          {take.length < fresh.length ? (
            <span className="text-ink-400">
              · {fresh.length - take.length} left after this one
            </span>
          ) : null}
        </div>
      ) : null}
      {note ? <p className="w-full text-[12px] text-ok">{note}</p> : null}
      {problem ? <p className="w-full text-[12px] text-danger">{problem}</p> : null}
    </div>
  );
}
