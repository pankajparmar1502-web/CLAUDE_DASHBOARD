"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Card, CardBody } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/input";
import { SavedFlash } from "@/components/ui/saved-flash";
import { chimeSaved, chimeMissed } from "@/lib/chime";
import { istToday } from "@/lib/ist";
import { addCancellations, addReturns, addShopSale, type MarkResult } from "./actions";
import { CANCEL_REASONS, RETURN_CONDITIONS, RETURN_REASONS, RETURN_TYPES } from "./mark-options";

function Note({ result }: { result: MarkResult | null }) {
  if (!result) return null;
  return (
    <div className={result.ok && result.added
      ? "rounded-card bg-ok-bg px-3 py-2 text-[13px] text-ok"
      : result.ok
        ? "rounded-card bg-warn-bg px-3 py-2 text-[13px] text-warn"
        : "rounded-card bg-danger-bg px-3 py-2 text-[13px] text-danger"}>
      <div>{result.message}</div>
      {result.missing.length ? (
        <div className="mt-1 text-[12px] opacity-90">
          Not found: <span className="sku">{result.missing.slice(0, 20).join(", ")}</span>
          {result.missing.length > 20 ? ` and ${result.missing.length - 20} more` : ""}
        </div>
      ) : null}
    </div>
  );
}

type Flash = { token: number; text: string };

/**
 * One place decides what a result sounds and looks like, so a cancellation and
 * a return confirm the same way. Anything that actually saved rings and
 * flashes green; anything that saved nothing gets the low note instead, so a
 * tracking number that could not be placed is never mistaken for a success.
 */
function announce(r: MarkResult, what: string, bump: (f: Flash) => void) {
  if (r.ok && r.added) {
    chimeSaved();
    bump({ token: Date.now(), text: `Saved \u2014 ${r.added} ${what}` });
  } else {
    chimeMissed();
  }
}

/** RTO and a customer return are different events on the shelf, so the banner names which one landed. */
function label(type: string, added: number) {
  const one = type === "RTO" ? "RTO" : "customer return";
  return added === 1 ? one : type === "RTO" ? "RTOs" : "customer returns";
}

const PASTE = "Order ID / AWB — paste many, separated by commas, spaces or new lines";

/**
 * Cancelling and returning both take a list rather than one at a time, because
 * that is how they arrive: a batch read off the marketplace panel. Each entry
 * is matched on either the order number or the tracking number, anything that
 * cannot be placed is named back rather than silently dropped, and an order
 * that already carries an open entry is skipped instead of being doubled.
 */
export function AddCancelForm() {
  const router = useRouter();
  const [, startTransition] = useTransition();
  const [keys, setKeys] = useState("");
  const [reason, setReason] = useState<string>(CANCEL_REASONS[0]);
  const [remark, setRemark] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<MarkResult | null>(null);
  const [flash, setFlash] = useState<Flash>({ token: 0, text: "" });

  return (
    <Card className="mb-4">
      <SavedFlash token={flash.token} text={flash.text} />
      <CardBody className="space-y-2.5">
        <h3 className="text-[11px] font-semibold uppercase tracking-[0.08em] text-ink-500">Add cancel / NSZ</h3>
        <div className="flex flex-wrap items-center gap-2">
          <Input value={keys} onChange={(e) => setKeys(e.target.value)} placeholder={PASTE} className="h-9 w-full sm:min-w-72 flex-1 text-[13px]" />
          <Select value={reason} onChange={(e) => setReason(e.target.value)} className="h-9 w-full sm:w-64 text-[13px]">
            {CANCEL_REASONS.map((r) => <option key={r} value={r}>{r}</option>)}
          </Select>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Input value={remark} onChange={(e) => setRemark(e.target.value)} placeholder="Remark (optional)" className="h-9 w-full sm:w-72 text-[13px]" />
          <Button variant="primary" disabled={busy || !keys.trim()} onClick={async () => {
            setBusy(true);
            const r = await addCancellations({ keys, reason, remark });
            setResult(r);
            announce(r, r.added === 1 ? "order cancelled" : "orders cancelled", setFlash);
            setBusy(false);
            if (r.ok && r.added) { setKeys(""); setRemark(""); startTransition(() => router.refresh()); }
          }}>{busy ? "Saving…" : "Add"}</Button>
        </div>
        <Note result={result} />
      </CardBody>
    </Card>
  );
}

export function AddReturnForm() {
  const router = useRouter();
  const [, startTransition] = useTransition();
  const [keys, setKeys] = useState("");
  const [type, setType] = useState<string>(RETURN_TYPES[0].value);
  const [reason, setReason] = useState<string>(RETURN_REASONS[0]);
  const [condition, setCondition] = useState<string>(RETURN_CONDITIONS[0]);
  const [remark, setRemark] = useState("");
  const [receivedOn, setReceivedOn] = useState(istToday());
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<MarkResult | null>(null);
  const [flash, setFlash] = useState<Flash>({ token: 0, text: "" });

  return (
    <Card className="mb-4">
      <SavedFlash token={flash.token} text={flash.text} />
      <CardBody className="space-y-2.5">
        <h3 className="text-[11px] font-semibold uppercase tracking-[0.08em] text-ink-500">Add return</h3>
        <div className="flex flex-wrap items-center gap-2">
          <Input value={keys} onChange={(e) => setKeys(e.target.value)} placeholder={PASTE} className="h-9 w-full sm:min-w-72 flex-1 text-[13px]" />
          <Select value={type} onChange={(e) => setType(e.target.value)} className="h-9 w-56 text-[13px]">
            {RETURN_TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
          </Select>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Select value={reason} onChange={(e) => setReason(e.target.value)} className="h-9 w-56 text-[13px]">
            {RETURN_REASONS.map((r) => <option key={r} value={r}>{r}</option>)}
          </Select>
          <Select value={condition} onChange={(e) => setCondition(e.target.value)} className="h-9 w-56 text-[13px]">
            {RETURN_CONDITIONS.map((c) => <option key={c} value={c}>{c}</option>)}
          </Select>
          <Input type="date" value={receivedOn} onChange={(e) => setReceivedOn(e.target.value)} className="h-9 w-44 text-[13px]" />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Input value={remark} onChange={(e) => setRemark(e.target.value)} placeholder="Remark (optional)" className="h-9 w-full sm:w-72 text-[13px]" />
          <Button variant="primary" disabled={busy || !keys.trim()} onClick={async () => {
            setBusy(true);
            const r = await addReturns({ keys, type, reason, condition, remark, receivedOn });
            setResult(r);
            announce(r, label(type, r.added), setFlash);
            setBusy(false);
            if (r.ok && r.added) { setKeys(""); setRemark(""); startTransition(() => router.refresh()); }
          }}>{busy ? "Saving…" : "Add"}</Button>
        </div>
        <p className="text-xs text-ink-500">
          Condition decides stock: anything marked damaged does not go back on the shelf.
        </p>
        <Note result={result} />
      </CardBody>
    </Card>
  );
}


export type SkuOption = { code: string; category: string };

/**
 * A counter sale, typed in by hand. Picking a Master SKU fills the category
 * from the catalogue, so the same product cannot land under two categories
 * depending on who entered it.
 */
export function AddShopSaleForm({ skus }: { skus: SkuOption[] }) {
  const router = useRouter();
  const [, startTransition] = useTransition();
  const [saleDate, setSaleDate] = useState(istToday());
  const [customer, setCustomer] = useState("");
  const [category, setCategory] = useState("");
  const [sku, setSku] = useState("");
  const [qty, setQty] = useState("1");
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [note2, setNote2] = useState<{ ok: boolean; text: string } | null>(null);

  /**
   * Every SKU already carries its category, so asking for it again only
   * offered a way to file a sale under the wrong one. It is read off the SKU
   * instead, and still saved with the sale.
   */
  function chooseSku(value: string) {
    setSku(value);
    const found = skus.find((s) => s.code.toLowerCase() === value.trim().toLowerCase());
    setCategory(found?.category ?? "");
  }

  return (
    <Card className="mb-4">
      <CardBody className="space-y-2.5">
        <h3 className="text-[11px] font-semibold uppercase tracking-[0.08em] text-ink-500">Add shop sale</h3>

        <div className="flex flex-wrap items-center gap-2">
          <Input type="date" value={saleDate} onChange={(e) => setSaleDate(e.target.value)} className="h-9 w-44 text-[13px]" />
          {/*
            Most counter sales are recorded as Cash or Online rather than by
            name, so both are offered as suggestions - and the box still takes
            a real customer name typed in full.
          */}
          <Input list="shop-sale-customers" value={customer} onChange={(e) => setCustomer(e.target.value)}
            placeholder="Customer name, Cash, Online or Porter" className="h-9 w-56 text-[13px]" />
          <datalist id="shop-sale-customers">
            <option value="Cash" />
            <option value="Online" />
            <option value="Porter" />
          </datalist>
          <Input list="shop-sale-skus" value={sku} onChange={(e) => chooseSku(e.target.value)}
            placeholder="SKU" className="h-9 w-full sm:w-64 text-[13px]" />
          <datalist id="shop-sale-skus">
            {skus.map((s) => <option key={s.code} value={s.code} />)}
          </datalist>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Input type="number" min="1" step="1" value={qty} onChange={(e) => setQty(e.target.value)}
            className="h-9 w-20 text-[13px]" />
          <Input type="number" min="0" step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)}
            placeholder="Amount &#8377;" className="h-9 w-40 text-[13px]" />
          <Input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Note (optional)" className="h-9 w-full sm:w-64 text-[13px]" />
          <Button variant="primary" disabled={busy || !sku.trim() || !amount.trim()} onClick={async () => {
            setBusy(true);
            const r = await addShopSale({ saleDate, sku, category, qty, amount, customer, note });
            setNote2({ ok: r.ok, text: r.message });
            setBusy(false);
            if (r.ok) {
              setSku(""); setAmount(""); setQty("1"); setCustomer(""); setNote("");
              startTransition(() => router.refresh());
            }
          }}>{busy ? "Saving\u2026" : "Add sale"}</Button>
        </div>

        {note2 ? (
          <div className={note2.ok ? "rounded-card bg-ok-bg px-3 py-2 text-[13px] text-ok" : "rounded-card bg-danger-bg px-3 py-2 text-[13px] text-danger"}>{note2.text}</div>
        ) : null}

        <p className="text-xs text-ink-500">
          Counter sales carry no tracking number, so they are counted apart from dispatches and feed the
          shop side of the Evergreen total.
        </p>
      </CardBody>
    </Card>
  );
}
