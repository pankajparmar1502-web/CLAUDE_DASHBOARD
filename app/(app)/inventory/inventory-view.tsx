"use client";
import { useMemo, useState } from "react";
import { Search } from "lucide-react";
import { PageHeader } from "@/components/page-header";
import { ExportButtons } from "@/components/export-buttons";
import { Card, CardBody, StatCard } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { TableWrap, Table, Th, Td, Tr, Empty } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { count, inr } from "@/lib/utils";
import { prettyDay } from "@/lib/ist";

export type StockRow = {
  id: string; name: string; unit: string; trackingFrom: string; lowStock: number;
  added: number; adjusted: number; damaged: number;
  dispatched: number; returned: number; current: number;
  bags: number | null; linkedSkus: string[];
};

const qty = (n: number, unit: string) => `${inr(n, Number.isInteger(n) ? 0 : 1)} ${unit}`;

export function InventoryView({ rows }: { rows: StockRow[] }) {
  const [query, setQuery] = useState("");

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter((r) => r.name.toLowerCase().includes(q) || r.linkedSkus.some((s) => s.toLowerCase().includes(q)));
  }, [rows, query]);

  const low = rows.filter((r) => r.current <= r.lowStock).length;
  const unlinked = rows.filter((r) => r.linkedSkus.length === 0).length;

  const exportTable = () => ({
    title: "Inventory", name: "inventory",
    columns: ["Item", "Unit", "Tracking from", "Added", "Dispatched", "Returned", "Damaged", "Adjusted", "Current stock", "Bags / boxes", "Linked SKUs"],
    rows: filtered.map((r) => [r.name, r.unit, r.trackingFrom, r.added, r.dispatched, r.returned, r.damaged, r.adjusted, r.current, r.bags ?? "", r.linkedSkus.join(" | ")]),
  });

  return (
    <>
      <PageHeader
        title="Inventory"
        subtitle="Stock is worked out, not stored: what you added, minus what was dispatched since the tracking date, plus resellable returns. Cancelled orders never consume stock; a damaged return stays a loss."
        actions={<ExportButtons build={exportTable} />}
      />

      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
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
            <Th className="text-right">Linked SKUs</Th>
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
                    ) : <div className="mt-1 text-[11px] text-warn">No Master SKU linked</div>}
                  </Td>
                  <Td className="whitespace-nowrap text-ink-600">{prettyDay(r.trackingFrom)}</Td>
                  <Td className="tabular text-right">{qty(r.added, r.unit)}</Td>
                  <Td className="tabular text-right text-ink-600">{qty(r.dispatched, r.unit)}</Td>
                  <Td className="tabular text-right text-ink-600">{qty(r.returned, r.unit)}</Td>
                  <Td className="tabular text-right text-ink-600">{qty(r.damaged, r.unit)}</Td>
                  <Td className={isLow ? "tabular text-right font-semibold text-danger" : "tabular text-right font-semibold"}>{qty(r.current, r.unit)}</Td>
                  <Td className="tabular text-right text-ink-600">{r.bags == null ? "—" : inr(r.bags, 1)}</Td>
                  <Td className="tabular text-right text-ink-600">{r.linkedSkus.length}</Td>
                </Tr>
              );
            })}
            {!filtered.length ? <Empty colSpan={9}>No stock items yet.</Empty> : null}
          </tbody>
        </Table>
      </TableWrap>
    </>
  );
}
