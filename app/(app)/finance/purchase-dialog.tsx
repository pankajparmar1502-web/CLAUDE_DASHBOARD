"use client";
import { useMemo, useState, useTransition } from "react";
import { Check, Plus, Trash2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { rupees } from "@/lib/utils";
import { approvePurchase } from "./actions";

export type PurchaseSku = {
  code: string; tracked: boolean;
  /** A product group: bought loose, then packed into its sizes. */
  group: boolean;
  /** How many sizes the group holds. */
  sizes: number;
};

type Line = {
  sku: string; qty: string; purchase_price: string; transport: string; opening_stock: string;
};

const blank = (): Line => ({ sku: "", qty: "", purchase_price: "", transport: "", opening_stock: "" });
const num = (v: string) => { const n = Number(v.replace(/[^0-9.]/g, "")); return Number.isFinite(n) ? n : 0; };

/**
 * What a purchase bought, asked at the moment of approving it.
 *
 * Deliberately in the way: the approval does not go through until someone has
 * said which SKU and how much. That is the whole value — a figure that nobody
 * is made to supply is a figure nobody ever supplies.
 */
export function PurchaseDialog({ expense, skus, onClose, onDone }: {
  expense: { id: string; amount: number; paid_to: string; entered_by: string | null };
  skus: PurchaseSku[];
  onClose: () => void;
  onDone: (message: string, ok: boolean) => void;
}) {
  const [lines, setLines] = useState<Line[]>([blank()]);
  const [busy, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  const found = useMemo(() => new Map(skus.map((s) => [s.code, s])), [skus]);

  const set = (i: number, patch: Partial<Line>) =>
    setLines((ls) => ls.map((l, j) => (j === i ? { ...l, ...patch } : l)));

  // What the lines add up to, against what actually left the account. They do
  // not have to agree — one bill can carry freight and taxes the lines leave
  // out — but a wide gap is usually a typo, and worth seeing before approving.
  const counted = lines.reduce((a, l) => a + num(l.qty) * num(l.purchase_price), 0);
  const gap = Number(expense.amount) - counted;

  // Paying off goods that came in on credit: the stock went on the shelf the
  // day it arrived, so this approval must not add it a second time.
  const payOnly = () =>
    startTransition(async () => {
      setError(null);
      const res = await approvePurchase(expense.id, [], true);
      if (res.ok) { onDone(res.message, true); onClose(); }
      else setError(res.message);
    });

  const save = () =>
    startTransition(async () => {
      setError(null);
      const res = await approvePurchase(expense.id, lines
        .filter((l) => l.sku.trim() && num(l.qty) > 0)
        .map((l) => ({
          sku: l.sku.trim(),
          qty: num(l.qty),
          purchase_price: l.purchase_price.trim() ? num(l.purchase_price) : null,
          transport: l.transport.trim() ? num(l.transport) : null,
          opening_stock: l.opening_stock.trim() ? num(l.opening_stock) : null,
        })));
      if (res.ok) { onDone(res.message, true); onClose(); }
      else setError(res.message);
    });

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-ink-900/40 p-4">
      <div className="mt-8 w-full max-w-4xl rounded-card border border-ink-200 bg-white shadow-lift">
        <div className="flex items-start justify-between gap-3 border-b border-ink-100 px-5 py-4">
          <div className="min-w-0">
            <div className="text-[15px] font-semibold text-ink-900">What did this purchase buy?</div>
            <p className="mt-1 text-[12.5px] text-ink-500">
              {rupees(Number(expense.amount))}
              {expense.paid_to ? ` · ${expense.paid_to}` : ""}
              {expense.entered_by ? ` · entered by ${expense.entered_by}` : ""}
            </p>
          </div>
          <Button size="sm" variant="ghost" onClick={onClose}>
            <X className="h-4 w-4" strokeWidth={2} />
          </Button>
        </div>

        <div className="space-y-3 px-5 py-4">
          {error ? (
            <div className="rounded-card bg-danger-bg px-3 py-2 text-[13px] text-danger">{error}</div>
          ) : null}

          {lines.map((l, i) => {
            const entry = found.get(l.sku);
            const known = Boolean(entry);
            const tracked = entry?.tracked === true;
            return (
              <div key={i} className="rounded-card border border-ink-200 bg-ink-50 p-3">
                <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-5">
                  <div className="lg:col-span-2">
                    <Label>SKU</Label>
                    <Input
                      list="purchase-skus"
                      value={l.sku}
                      onChange={(e) => set(i, { sku: e.target.value })}
                      placeholder="SKU, or the group for loose stock"
                    />
                  </div>
                  <div>
                    <Label>{entry?.group ? "Single units bought" : "Quantity bought"}</Label>
                    <Input value={l.qty} inputMode="decimal"
                      onChange={(e) => set(i, { qty: e.target.value })} placeholder="100" />
                  </div>
                  <div>
                    <Label>{entry?.group ? "Price / single unit" : "Purchase price / unit"}</Label>
                    <Input value={l.purchase_price} inputMode="decimal"
                      onChange={(e) => set(i, { purchase_price: e.target.value })} placeholder="34.05" />
                  </div>
                  <div>
                    <Label>Transport / unit</Label>
                    <Input value={l.transport} inputMode="decimal"
                      onChange={(e) => set(i, { transport: e.target.value })} placeholder="4.60" />
                  </div>
                </div>

                <div className="mt-2 flex flex-wrap items-center gap-2">
                  {l.sku && !known ? (
                    <Badge tone="danger">Not a Master SKU — check the spelling</Badge>
                  ) : null}

                  {l.sku && tracked ? <Badge tone="ok">Tracked</Badge> : null}
                  {entry?.group ? (
                    <Badge tone="brand">
                      Loose stock · prices {entry.sizes} sizes from this rate
                    </Badge>
                  ) : null}

                  <span className="flex-1" />
                  {num(l.qty) && num(l.purchase_price) ? (
                    <span className="tabular text-[12px] text-ink-600">
                      {rupees(num(l.qty) * num(l.purchase_price))}
                    </span>
                  ) : null}
                  {lines.length > 1 ? (
                    <Button size="sm" variant="ghost"
                      onClick={() => setLines((ls) => ls.filter((_, j) => j !== i))}>
                      <Trash2 className="h-4 w-4 text-danger" strokeWidth={1.75} />
                    </Button>
                  ) : null}
                </div>
                {/* Counting has to start somewhere, and this is the first time
                    anybody has had a reason to count. Given its own block
                    because inline it read as part of the row above. */}
                {l.sku && known && !tracked ? (
                  <div className="mt-2 rounded-card border border-warn bg-warn-bg px-3 py-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge tone="warn">Stock not counted yet</Badge>
                      <span className="text-[12.5px] text-ink-700">
                        How many were already lying in the godown <strong>before</strong> this purchase?
                      </span>
                    </div>
                    <div className="mt-2 flex flex-wrap items-end gap-2">
                      <div>
                        <Label>Already on the shelf</Label>
                        <Input
                          className="w-32"
                          value={l.opening_stock}
                          inputMode="decimal"
                          onChange={(e) => set(i, { opening_stock: e.target.value })}
                          placeholder="0"
                        />
                      </div>
                      <span className="pb-2 text-[12px] text-ink-600">
                        {num(l.opening_stock) || num(l.qty)
                          ? `Stock becomes ${(num(l.opening_stock) + num(l.qty)).toLocaleString("en-IN")}`
                          : "Put 0 if there were none, or you do not know"}
                      </span>
                    </div>
                  </div>
                ) : null}
              </div>
            );
          })}

          <datalist id="purchase-skus">
            {skus.map((s) => (
              <option key={s.code} value={s.code}>
                {s.group ? `loose stock · ${s.sizes} sizes` : ""}
              </option>
            ))}
          </datalist>

          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" variant="ghost" onClick={() => setLines((ls) => [...ls, blank()])}>
              <Plus className="h-4 w-4" strokeWidth={2} /> Another SKU
            </Button>
            <span className="flex-1" />
            {counted > 0 ? (
              <span className="text-[12.5px] text-ink-600">
                Lines come to <strong className="tabular text-ink-900">{rupees(counted)}</strong>
                {Math.abs(gap) >= 1 ? (
                  <span className={Math.abs(gap) > Number(expense.amount) * 0.1 ? "text-danger" : "text-ink-500"}>
                    {" "}· {gap > 0 ? `${rupees(gap)} of the bill not accounted for` : `${rupees(-gap)} over the bill`}
                  </span>
                ) : null}
              </span>
            ) : null}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 border-t border-ink-100 px-5 py-3">
          <Button variant="primary" size="sm" onClick={save} disabled={busy}>
            <Check className="h-4 w-4" strokeWidth={2} /> {busy ? "Saving…" : "Approve and update stock"}
          </Button>
          <Button variant="ghost" size="sm" onClick={payOnly} disabled={busy}>
            Stock already added — payment only
          </Button>
          <Button variant="ghost" size="sm" onClick={onClose}>Cancel</Button>
          <span className="flex-1" />
          <span className="text-[12px] text-ink-500">
            Stock goes up, and the purchase and transport rates are saved against each SKU.
            Use <strong>payment only</strong> for goods bought on credit and already counted.
          </span>
        </div>
      </div>
    </div>
  );
}
