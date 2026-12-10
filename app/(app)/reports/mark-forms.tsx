"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Card, CardBody } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/input";
import { istToday } from "@/lib/ist";
import {
  CANCEL_REASONS, RETURN_CONDITIONS, RETURN_REASONS, RETURN_TYPES,
  addCancellations, addReturns, type MarkResult,
} from "./actions";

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

  return (
    <Card className="mb-4">
      <CardBody className="space-y-2.5">
        <h3 className="text-[11px] font-semibold uppercase tracking-[0.08em] text-ink-500">Add cancel / NSZ</h3>
        <div className="flex flex-wrap items-center gap-2">
          <Input value={keys} onChange={(e) => setKeys(e.target.value)} placeholder={PASTE} className="h-9 min-w-72 flex-1 text-[13px]" />
          <Select value={reason} onChange={(e) => setReason(e.target.value)} className="h-9 w-64 text-[13px]">
            {CANCEL_REASONS.map((r) => <option key={r} value={r}>{r}</option>)}
          </Select>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Input value={remark} onChange={(e) => setRemark(e.target.value)} placeholder="Remark (optional)" className="h-9 w-72 text-[13px]" />
          <Button variant="primary" disabled={busy || !keys.trim()} onClick={async () => {
            setBusy(true);
            const r = await addCancellations({ keys, reason, remark });
            setResult(r);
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

  return (
    <Card className="mb-4">
      <CardBody className="space-y-2.5">
        <h3 className="text-[11px] font-semibold uppercase tracking-[0.08em] text-ink-500">Add return</h3>
        <div className="flex flex-wrap items-center gap-2">
          <Input value={keys} onChange={(e) => setKeys(e.target.value)} placeholder={PASTE} className="h-9 min-w-72 flex-1 text-[13px]" />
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
          <Input value={remark} onChange={(e) => setRemark(e.target.value)} placeholder="Remark (optional)" className="h-9 w-72 text-[13px]" />
          <Button variant="primary" disabled={busy || !keys.trim()} onClick={async () => {
            setBusy(true);
            const r = await addReturns({ keys, type, reason, condition, remark, receivedOn });
            setResult(r);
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
