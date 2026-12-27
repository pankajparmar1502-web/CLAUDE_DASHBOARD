"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ArrowRight, Check, Plus, Trash2, X } from "lucide-react";
import { Card, CardBody, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input, Label, Select } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { TableWrap, Table, Th, Td, Tr, Empty } from "@/components/ui/table";
import { ALL_FIRMS } from "@/lib/firms";
import { prettyDay, istToday } from "@/lib/ist";
import { rupees } from "@/lib/utils";
import { balances, type Transfer } from "@/lib/transfers";
import { decideTransfer, deleteTransfer, saveTransfer } from "./actions";

const MODES = ["NEFT", "Cash", "UPI / GPay / PhonePe", "Cheque", "Debit/Credit Card", "Other"];

/**
 * Money one firm put in for another.
 *
 * Shown apart from expenses because it is not one: the spend is recorded
 * where the money actually left the business, and this only says whose money
 * it was. The top of the card is the part that gets looked at — who is still
 * out of pocket.
 */
export function TransfersCard({ transfers }: { transfers: Transfer[] }) {
  const router = useRouter();
  const [, startTransition] = useTransition();
  const [adding, setAdding] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);

  const pending = transfers.filter((t) => t.status === "Pending");
  const settled = transfers.filter((t) => t.status === "Approved");
  const owed = balances(transfers);

  const after = (r: { ok: boolean; message: string }) => {
    setNote({ ok: r.ok, text: r.message });
    if (r.ok) { setAdding(false); startTransition(() => router.refresh()); }
  };
  const run = (fn: () => Promise<{ ok: boolean; message: string }>) =>
    startTransition(async () => after(await fn()));

  const row = (t: Transfer, isPending: boolean) => (
    <Tr key={t.id}>
      <Td className="whitespace-nowrap">{prettyDay(t.transfer_date)}</Td>
      <Td className="whitespace-nowrap text-ink-900">
        {t.from_firm} <ArrowRight className="inline h-3 w-3 text-ink-400" strokeWidth={2} /> {t.to_firm}
      </Td>
      <Td className="text-ink-600">{t.note || "—"}</Td>
      <Td className="text-ink-600">{t.payment_mode}</Td>
      <Td>{t.entered_by ? <Badge tone="brand">{t.entered_by}</Badge> : <span className="text-ink-400">—</span>}</Td>
      <Td className="tabular text-right font-medium">{rupees(Number(t.amount))}</Td>
      <Td className="whitespace-nowrap text-right">
        {isPending ? (
          <>
            <Button size="sm" variant="primary" title="Approve"
              onClick={() => run(() => decideTransfer(t.id, true))}>
              <Check className="h-4 w-4" strokeWidth={2} />
            </Button>
            <Button size="sm" variant="ghost" title="Turn it down"
              onClick={() => run(() => decideTransfer(t.id, false))}>
              <X className="h-4 w-4 text-danger" strokeWidth={2} />
            </Button>
          </>
        ) : (
          <Button size="sm" variant="ghost" title="Remove"
            onClick={() => {
              if (!window.confirm(`Remove ${rupees(Number(t.amount))} from ${t.from_firm} to ${t.to_firm}?`)) return;
              run(() => deleteTransfer(t.id));
            }}>
            <Trash2 className="h-4 w-4 text-danger" strokeWidth={1.75} />
          </Button>
        )}
      </Td>
    </Tr>
  );

  return (
    <Card className="mb-4">
      <CardHeader>
        <div className="min-w-0">
          <CardTitle>Between the firms</CardTitle>
          <p className="mt-1 text-[12px] text-ink-500">
            One firm paying in for another. Not an expense — the spend itself is recorded separately.
          </p>
        </div>
        <Button size="sm" onClick={() => setAdding(!adding)}>
          <Plus className="h-4 w-4" strokeWidth={2} /> Record a transfer
        </Button>
      </CardHeader>

      <CardBody className="space-y-4">
        {note ? (
          <div className={note.ok
            ? "rounded-card bg-ok-bg px-3 py-2 text-[13px] text-ok"
            : "rounded-card bg-danger-bg px-3 py-2 text-[13px] text-danger"}>{note.text}</div>
        ) : null}

        {/* Who is out of pocket, netted both ways so a pair is one line. */}
        {owed.length ? (
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {owed.map((b) => (
              <div key={`${b.a}|${b.b}`} className="rounded-card border border-ink-200 bg-ink-50 px-3 py-2">
                <div className="text-[12px] text-ink-600">
                  <strong className="text-ink-900">{b.b}</strong> owes <strong className="text-ink-900">{b.a}</strong>
                </div>
                <div className="tabular mt-0.5 text-[15px] font-semibold text-ink-900">{rupees(b.net)}</div>
              </div>
            ))}
          </div>
        ) : (
          <p className="text-[12.5px] text-ink-500">Nothing outstanding between the firms.</p>
        )}

        {adding ? (
          <form action={async (fd) => after(await saveTransfer(fd))}
            className="grid gap-3 rounded-card border border-ink-200 bg-ink-50 p-3 sm:grid-cols-3 lg:grid-cols-6">
            <div><Label>Date</Label><Input type="date" name="transfer_date" defaultValue={istToday()} required /></div>
            <div>
              <Label>Paid by</Label>
              <Select name="from_firm" required>{ALL_FIRMS.map((f) => <option key={f} value={f}>{f}</option>)}</Select>
            </div>
            <div>
              <Label>Received by</Label>
              <Select name="to_firm" required defaultValue={ALL_FIRMS[ALL_FIRMS.length - 1]}>
                {ALL_FIRMS.map((f) => <option key={f} value={f}>{f}</option>)}
              </Select>
            </div>
            <div><Label>Amount ₹</Label><Input name="amount" inputMode="decimal" placeholder="119200" required /></div>
            <div>
              <Label>Mode</Label>
              <Select name="payment_mode" defaultValue="NEFT">{MODES.map((m) => <option key={m} value={m}>{m}</option>)}</Select>
            </div>
            <div><Label>What for</Label><Input name="note" placeholder="Pot supplier payment" /></div>
            <div className="sm:col-span-3 lg:col-span-6">
              <Button type="submit" size="sm" variant="primary">Save</Button>
            </div>
          </form>
        ) : null}

        {pending.length ? (
          <div>
            <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-[0.07em] text-warn">
              Waiting for approval — {pending.length}
            </div>
            <TableWrap>
              <Table>
                <thead><tr><Th>Date</Th><Th>From → To</Th><Th>What for</Th><Th>Mode</Th><Th>Entered by</Th><Th className="text-right">Amount</Th><Th /></tr></thead>
                <tbody>{pending.map((t) => row(t, true))}</tbody>
              </Table>
            </TableWrap>
          </div>
        ) : null}

        <TableWrap>
          <Table>
            <thead><tr><Th>Date</Th><Th>From → To</Th><Th>What for</Th><Th>Mode</Th><Th>Entered by</Th><Th className="text-right">Amount</Th><Th /></tr></thead>
            <tbody>
              {settled.map((t) => row(t, false))}
              {!settled.length ? <Empty colSpan={7}>No transfers recorded.</Empty> : null}
            </tbody>
          </Table>
        </TableWrap>
      </CardBody>
    </Card>
  );
}
