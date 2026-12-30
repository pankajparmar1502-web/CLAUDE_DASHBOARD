"use client";
import { useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Link2 as LinkIcon, Minus, Plus, Search, X } from "lucide-react";
import { PageHeader } from "@/components/page-header";
import { ExportButtons } from "@/components/export-buttons";
import { Card, CardBody, StatCard } from "@/components/ui/card";
import { Input, Select, Label } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { SkuPicker } from "@/components/ui/sku-picker";
import { addMovement, addItem, linkSku, unlinkSku, deleteMovement } from "./actions";
import { TableWrap, Table, Th, Td, Tr, Empty } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { count, inr } from "@/lib/utils";
import { prettyDay } from "@/lib/ist";
import { useSaveNote } from "@/components/ui/save-note";

export type StockRow = {
  id: string; name: string; unit: string; trackingFrom: string; lowStock: number;
  added: number; adjusted: number; damaged: number;
  dispatched: number; returned: number; current: number;
  bags: number | null; linkedSkus: string[];
  /** Landed cost of one unit: purchase + transport, with GST. Null when no linked SKU has a price. */
  unitValue: number | null;
  history: { id: string; date: string; qty: number; kind: "purchase" | "adjust" | "damage"; note: string | null }[];
};

const qty = (n: number, unit: string) => `${inr(n, Number.isInteger(n) ? 0 : 1)} ${unit}`;

export function InventoryView({ rows, masterCodes, today }: {
  rows: StockRow[]; masterCodes: string[]; today: string;
}) {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [move, setMove] = useState<{ row: StockRow; kind: "purchase" | "damage" | "adjust" } | null>(null);
  const [links, setLinks] = useState<StockRow | null>(null);
  const [adding, setAdding] = useState(false);
  const [note, setNote, flash] = useSaveNote();
  const [, startTransition] = useTransition();

  const after = (r: { ok: boolean; message: string }) => {
    setNote({ ok: r.ok, text: r.message });
    if (r.ok) { setMove(null); setAdding(false); startTransition(() => router.refresh()); }
  };

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter((r) => r.name.toLowerCase().includes(q) || r.linkedSkus.some((s) => s.toLowerCase().includes(q)));
  }, [rows, query]);

  const low = rows.filter((r) => r.current <= r.lowStock).length;

  // Stock is worth what it cost to get here, so a below-zero count is left out
  // rather than subtracted: it is a counting error, not money on the shelf.
  const valueOf = (r: StockRow) =>
    r.unitValue == null || r.current <= 0 ? null : r.current * r.unitValue;
  const totalValue = rows.reduce((n, r) => n + (valueOf(r) ?? 0), 0);
  const unpriced = rows.filter((r) => r.unitValue == null).length;
  const unlinked = rows.filter((r) => r.linkedSkus.length === 0).length;

  const exportTable = () => ({
    title: "Inventory", name: "inventory",
    columns: ["Item", "Unit", "Tracking from", "Added", "Dispatched", "Returned", "Damaged", "Adjusted", "Current stock", "Bags / boxes", "Rate / unit", "Stock value", "Linked SKUs"],
    rows: filtered.map((r) => [r.name, r.unit, r.trackingFrom, r.added, r.dispatched, r.returned, r.damaged, r.adjusted, r.current, r.bags ?? "",
      r.unitValue == null ? "" : Math.round(r.unitValue * 100) / 100,
      valueOf(r) == null ? "" : Math.round(valueOf(r)!), r.linkedSkus.join(" | ")]),
  });

  return (
    <>
      <PageHeader
        title="Inventory"
        subtitle="Stock is worked out, not stored: what you added, minus what was dispatched since the tracking date, plus resellable returns. Cancelled orders never consume stock; a damaged return stays a loss."
        actions={<><Button variant="primary" onClick={() => setAdding(true)}><Plus className="h-4 w-4" strokeWidth={2} /> New item</Button><ExportButtons build={exportTable} /></>}
      />

      {flash}
      {note ? (
        <div className={`mb-3 rounded-input border px-3 py-2 text-[13px] ${note.ok ? "border-brand-200 bg-ok-bg text-ok" : "border-danger/20 bg-danger-bg text-danger"}`}>
          {note.text}
        </div>
      ) : null}

      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Stock value" value={`\u20b9${inr(Math.round(totalValue), 0)}`}
          caption={unpriced ? `${count(unpriced)} item${unpriced === 1 ? "" : "s"} without a rate` : "Purchase + transport, with GST"}
          tone={unpriced ? "warn" : "default"} />
        <StatCard label="Items tracked" value={count(rows.length)} />
        <StatCard label="Low stock" value={count(low)} tone={low ? "warn" : "default"} caption="At or below the alert level" />
        <StatCard label="Not linked" value={count(unlinked)} tone={unlinked ? "warn" : "default"} caption="No Master SKU attached yet" />
        <StatCard label="Below zero" value={count(rows.filter((r) => r.current < 0).length)}
          tone={rows.some((r) => r.current < 0) ? "danger" : "default"} caption="More dispatched than added" />
      </div>

      <Card className="mb-4">
        <CardBody>
          <div className="relative max-w-sm">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-400" />
            <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search item or linked SKU" className="h-8 pl-8 text-[13px]" />
          </div>
        </CardBody>
      </Card>

      <TableWrap>
        <Table>
          <thead><tr>
            <Th>Item</Th><Th>Tracking from</Th>
            <Th className="text-right">Added</Th><Th className="text-right">Dispatched</Th>
            <Th className="text-right">Returned</Th><Th className="text-right">Damaged</Th>
            <Th className="text-right">Current stock</Th><Th className="text-right">Bags / boxes</Th>
            <Th className="text-right">Rate / unit</Th>
            <Th className="text-right">Stock value</Th>
            <Th className="text-right">Linked SKUs</Th><Th />
          </tr></thead>
          <tbody>
            {filtered.map((r) => {
              const isLow = r.current <= r.lowStock;
              return (
                <Tr key={r.id} className={r.current < 0 ? "bg-danger-bg/60" : undefined}>
                  <Td>
                    <div className="flex items-center gap-2">
                      <span className="sku font-medium">{r.name}</span>
                      {isLow ? <Badge tone={r.current < 0 ? "danger" : "warn"}>{r.current < 0 ? "Below zero" : "Low stock"}</Badge> : null}
                    </div>
                    {r.linkedSkus.length ? (
                      <div className="mt-1 text-[11px] text-ink-500">{r.linkedSkus.slice(0, 6).join("  ·  ")}{r.linkedSkus.length > 6 ? ` +${r.linkedSkus.length - 6}` : ""}</div>
                    ) : (
                      <button onClick={() => setLinks(r)}
                        className="mt-1 text-[11px] font-medium text-warn underline decoration-dotted underline-offset-2 hover:text-danger">
                        No Master SKU linked &mdash; link one
                      </button>
                    )}
                  </Td>
                  <Td className="whitespace-nowrap text-ink-600">{prettyDay(r.trackingFrom)}</Td>
                  <Td className="tabular text-right">{qty(r.added, r.unit)}</Td>
                  <Td className="tabular text-right text-ink-600">{qty(r.dispatched, r.unit)}</Td>
                  <Td className="tabular text-right text-ink-600">{qty(r.returned, r.unit)}</Td>
                  <Td className="tabular text-right text-ink-600">{qty(r.damaged, r.unit)}</Td>
                  <Td className={isLow ? "tabular text-right font-semibold text-danger" : "tabular text-right font-semibold"}>{qty(r.current, r.unit)}</Td>
                  <Td className="tabular text-right text-ink-600">{r.bags == null ? "—" : inr(r.bags, 1)}</Td>
                  <Td className="tabular text-right text-ink-600">
                    {r.unitValue == null ? "—" : `₹${inr(r.unitValue, r.unitValue < 10 ? 2 : 0)}`}
                  </Td>
                  <Td className="tabular text-right font-medium">
                    {valueOf(r) == null ? "—" : `₹${inr(Math.round(valueOf(r)!), 0)}`}
                  </Td>
                  <Td className="tabular text-right text-ink-600">{r.linkedSkus.length}</Td>
                  <Td>
                    <div className="flex items-center justify-end gap-1">
                      <Button size="sm" variant="primary" onClick={() => setMove({ row: r, kind: "purchase" })}
                        title={`Add stock to ${r.name}`}>
                        <Plus className="h-3.5 w-3.5" strokeWidth={2.5} /> In
                      </Button>
                      <Button size="sm" onClick={() => setMove({ row: r, kind: "damage" })}
                        title={`Write off damaged ${r.name}`}>
                        <Minus className="h-3.5 w-3.5" strokeWidth={2.5} /> Out
                      </Button>
                      <Button size="sm" onClick={() => setLinks(r)}
                        title={`Choose which Master SKUs draw stock from ${r.name}`}>
                        <LinkIcon className="h-3.5 w-3.5" strokeWidth={2.5} />
                        {r.linkedSkus.length ? `SKUs (${r.linkedSkus.length})` : "Link SKU"}
                      </Button>
                    </div>
                  </Td>
                </Tr>
              );
            })}
            {!filtered.length ? <Empty colSpan={10}>No stock items yet.</Empty> : null}
          </tbody>
        </Table>
      </TableWrap>

      {move ? (
        <MovementDialog
          row={rows.find((r) => r.id === move.row.id) ?? move.row}
          kind={move.kind} today={today}
          onClose={() => setMove(null)} onDone={after}
          onChanged={(r) => { setNote({ ok: r.ok, text: r.message }); if (r.ok) startTransition(() => router.refresh()); }}
        />
      ) : null}
      {adding ? <ItemDialog today={today} onClose={() => setAdding(false)} onDone={after} /> : null}
      {links ? (
        <LinksDialog row={links} masterCodes={masterCodes}
          onClose={() => setLinks(null)}
          onDone={(r) => { setNote({ ok: r.ok, text: r.message }); if (r.ok) startTransition(() => router.refresh()); }} />
      ) : null}
    </>
  );
}

function Shell({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-brand-950/50 p-4 backdrop-blur-sm sm:p-8" onClick={onClose}>
      <div className="w-full max-w-md rounded-card border border-ink-200 bg-white shadow-pop" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between gap-3 border-b border-ink-200 px-5 py-3.5">
          <h3 className="min-w-0 truncate text-[15px] font-semibold text-ink-900">{title}</h3>
          <button onClick={onClose} className="text-ink-400 transition-colors hover:text-ink-900" aria-label="Close">
            <X className="h-4 w-4" strokeWidth={2} />
          </button>
        </div>
        <div className="space-y-3 p-5">{children}</div>
      </div>
    </div>
  );
}

/**
 * Stock in, damage, or a correction after a count.
 *
 * The date matters as much as the amount: stock is added up from movements, and
 * one dated before the item's tracking date would be counted while the
 * dispatches that used it are not.
 */
function MovementDialog({ row, kind: initial, today, onClose, onDone, onChanged }: {
  row: StockRow; kind: "purchase" | "damage" | "adjust"; today: string;
  onClose: () => void;
  onDone: (r: { ok: boolean; message: string }) => void;
  onChanged: (r: { ok: boolean; message: string }) => void;
}) {
  const [kind, setKind] = useState(initial);
  const [busy, setBusy] = useState(false);
  // `disabled` arrives a render too late to stop a double-click: both submits
  // fire before React re-renders. This flag is set in the same tick, so the
  // second one finds the door already shut.
  const sending = useRef(false);
  const help = kind === "purchase"
    ? "Stock that arrived. Enter how much came in."
    : kind === "damage"
      ? "Stock lost or spoiled. Enter how much is gone."
      : "A count that came out different. Use a minus to reduce, a plus to raise.";

  return (
    <Shell title={row.name} onClose={onClose}>
      <form
        action={async (fd) => {
          if (sending.current) return;
          sending.current = true;
          setBusy(true);
          onDone(await addMovement(fd));
          sending.current = false;
          setBusy(false);
        }}
        className="space-y-3"
      >
        <input type="hidden" name="item_id" value={row.id} />
        <input type="hidden" name="kind" value={kind} />
        <div className="flex flex-wrap gap-1.5">
          {([["purchase", "Stock in"], ["damage", "Damaged"], ["adjust", "Correction"]] as const).map(([k, label]) => (
            <button key={k} type="button" onClick={() => setKind(k)}
              className={`rounded-md border px-3 py-1.5 text-[13px] font-medium transition-colors ${
                kind === k ? "border-transparent bg-brand-700 text-white" : "border-ink-200 bg-white text-ink-600 hover:bg-ink-100"}`}>
              {label}
            </button>
          ))}
        </div>
        <p className="text-xs leading-relaxed text-ink-500">{help}</p>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <Label>Quantity ({row.unit})</Label>
            <Input name="qty" type="number" step="0.01" required autoFocus
              placeholder={kind === "adjust" ? "e.g. -2.5" : "e.g. 50"} />
          </div>
          <div>
            <Label>Date</Label>
            <Input name="movement_date" type="date" defaultValue={today} max={today} required />
          </div>
        </div>
        <div>
          <Label>Note (optional)</Label>
          <Input name="note" placeholder="Bill number, supplier, why it was corrected" />
        </div>
        <p className="text-xs text-ink-500">
          Current stock {inr(row.current, Number.isInteger(row.current) ? 0 : 1)} {row.unit}. Counting starts {prettyDay(row.trackingFrom)}.
        </p>
        <div className="flex justify-end gap-2 pt-1">
          <Button type="button" onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="primary" disabled={busy}>{busy ? "Saving…" : "Save movement"}</Button>
        </div>
      </form>

      {row.history.length ? (
        <div className="border-t border-ink-200 pt-3">
          <div className="mb-1.5 text-xs font-medium text-ink-700">Stock history</div>
          <ul className="scrollbar-thin max-h-56 space-y-1 overflow-y-auto">
            {row.history.map((h) => (
              <li key={h.id} className="flex items-center gap-2 rounded-input border border-ink-200 px-2.5 py-1.5 text-[12px]">
                <span className="w-20 shrink-0 text-ink-500">{prettyDay(h.date)}</span>
                <span className={`w-16 shrink-0 font-medium ${h.kind === "purchase" ? "text-ok" : h.kind === "damage" ? "text-danger" : "text-ink-700"}`}>
                  {h.kind === "purchase" ? "Stock in" : h.kind === "damage" ? "Damaged" : "Correction"}
                </span>
                <span className="tabular w-16 shrink-0 text-right font-medium text-ink-900">
                  {h.kind === "damage" ? "-" : h.kind === "adjust" && h.qty > 0 ? "+" : ""}{inr(h.qty, Number.isInteger(h.qty) ? 0 : 1)}
                </span>
                <span className="min-w-0 flex-1 truncate text-ink-500">{h.note ?? ""}</span>
                <button
                  className="shrink-0 text-ink-400 transition-colors hover:text-danger"
                  title="Remove this movement"
                  onClick={async () => {
                    if (!window.confirm(`Remove ${h.kind === "purchase" ? "stock in" : h.kind} of ${h.qty} on ${prettyDay(h.date)}?`)) return;
                    onChanged(await deleteMovement(h.id));
                  }}
                ><X className="h-3.5 w-3.5" strokeWidth={2} /></button>
              </li>
            ))}
          </ul>
          <p className="mt-1.5 text-[11px] leading-relaxed text-ink-500">
            Stock is added up from these, so removing one changes the total.
          </p>
        </div>
      ) : null}

    </Shell>
  );
}

function ItemDialog({ today, onClose, onDone }: {
  today: string; onClose: () => void; onDone: (r: { ok: boolean; message: string }) => void;
}) {
  const [busy, setBusy] = useState(false);
  return (
    <Shell title="New stock item" onClose={onClose}>
      <form action={async (fd) => { setBusy(true); onDone(await addItem(fd)); setBusy(false); }} className="space-y-3">
        <div>
          <Label>Item name</Label>
          <Input name="name" required autoFocus placeholder="Vermicompost, 6&quot; black pot, …" />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <Label>Unit</Label>
            <Select name="unit" required defaultValue="pcs">
              {["kg", "litre", "pcs", "box"].map((u) => <option key={u} value={u}>{u}</option>)}
            </Select>
          </div>
          <div>
            <Label>Counting starts</Label>
            <Input name="tracking_from" type="date" defaultValue={today} max={today} required />
          </div>
          <div>
            <Label>Low-stock alert at</Label>
            <Input name="low_stock" type="number" min="0" step="0.01" defaultValue="0" />
          </div>
          <div>
            <Label>Bag / box size (optional)</Label>
            <Input name="bag_size" type="number" min="0" step="0.01" placeholder="e.g. 25" />
          </div>
        </div>
        <p className="text-xs leading-relaxed text-ink-500">
          Dispatches before the start date are ignored, so a new item does not go negative from
          history it was never part of.
        </p>
        <div className="flex justify-end gap-2 pt-1">
          <Button type="button" onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="primary" disabled={busy}>{busy ? "Saving…" : "Add item"}</Button>
        </div>
      </form>
    </Shell>
  );
}

/** Which Master SKUs draw on this item, and how much each dispatched unit takes. */
function LinksDialog({ row, masterCodes, onClose, onDone }: {
  row: StockRow; masterCodes: string[]; onClose: () => void;
  onDone: (r: { ok: boolean; message: string }) => void;
}) {
  const [sku, setSku] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <Shell title={`${row.name} — linked SKUs`} onClose={onClose}>
      {row.linkedSkus.length ? (
        <ul className="space-y-1">
          {row.linkedSkus.map((s) => (
            <li key={s} className="flex items-center justify-between gap-2 rounded-input border border-ink-200 px-2.5 py-1.5">
              <span className="sku truncate text-[12px] text-ink-800">{s}</span>
              <button
                className="shrink-0 text-ink-400 transition-colors hover:text-danger"
                title={`Unlink ${s}`}
                onClick={async () => { setBusy(true); onDone(await unlinkSku(row.id, s)); setBusy(false); onClose(); }}
              ><X className="h-3.5 w-3.5" strokeWidth={2} /></button>
            </li>
          ))}
        </ul>
      ) : <p className="text-[13px] text-warn">No Master SKU draws on this item yet, so dispatches never reduce it.</p>}

      <form action={async (fd) => { setBusy(true); onDone(await linkSku(fd)); setBusy(false); onClose(); }} className="space-y-3 border-t border-ink-200 pt-3">
        <input type="hidden" name="item_id" value={row.id} />
        <input type="hidden" name="sku" value={sku} />
        <div>
          <Label>Master SKU</Label>
          <SkuPicker options={masterCodes.map((c) => ({ code: c }))} value={sku} onPick={setSku} />
        </div>
        <div>
          <Label>Taken per dispatched unit ({row.unit})</Label>
          <Input name="qty_per_unit" type="number" min="0" step="0.001" defaultValue="1" required />
        </div>
        <div className="flex justify-end gap-2">
          <Button type="submit" variant="primary" disabled={!sku || busy}>{busy ? "Saving…" : "Link SKU"}</Button>
        </div>
      </form>
    </Shell>
  );
}
