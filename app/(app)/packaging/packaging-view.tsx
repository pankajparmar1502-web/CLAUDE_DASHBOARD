"use client";
import { useMemo, useState } from "react";
import { Search } from "lucide-react";
import { PageHeader } from "@/components/page-header";
import { ExportButtons } from "@/components/export-buttons";
import { Card, CardBody } from "@/components/ui/card";
import { TabStrip } from "@/components/ui/tabs";
import { Input, Select } from "@/components/ui/input";
import { TableWrap, Table, Th, Td, Tr, Empty } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { count, rupees } from "@/lib/utils";
import { MATERIAL_LABELS, type MaterialKind } from "@/lib/packaging";

export type PackagingRow = {
  sku: string; category: string; hasRecipe: boolean;
  meesho: number | null; flipkart: number | null;
  loose: string; bubble: string; box: string; meeshoBag: string; flipkartBag: string; tape: string;
};
export type MaterialRow = {
  id: string; kind: MaterialKind; size: string; mode: "unit" | "kg" | "roll";
  unitRate: number | null; purchasePrice: number | null; piecesPerKg: number | null;
  rollWidthCm: number | null; rollLengthM: number | null;
};

const CATEGORIES = ["Seeds", "Plants", "Chemicals", "Tools", "Media", "Irrigation"];
const dash = (v: string) => v || "—";

export function PackagingView({ rows, materials, flatPerOrder }: {
  rows: PackagingRow[]; materials: MaterialRow[]; flatPerOrder: { size: string; rate: number }[];
}) {
  const [tab, setTab] = useState<"skus" | "materials">("skus");
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("");
  const [state, setState] = useState<"" | "set" | "missing">("");

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return rows.filter((r) =>
      (!category || r.category === category) &&
      (!state || (state === "set" ? r.hasRecipe : !r.hasRecipe)) &&
      (!q || r.sku.toLowerCase().includes(q)));
  }, [rows, query, category, state]);

  const missing = rows.filter((r) => !r.hasRecipe).length;
  const flatTotal = flatPerOrder.reduce((a, f) => a + f.rate, 0);

  const exportTable = () =>
    tab === "materials"
      ? { title: "Packaging material rates", name: "packaging-materials",
          columns: ["Type", "Size", "Pricing", "Unit rate"],
          rows: materials.map((m) => [MATERIAL_LABELS[m.kind], m.size, m.mode, m.unitRate ?? ""]) }
      : { title: "Master SKU packaging", name: "packaging-costs",
          columns: ["SKU", "Category", "Meesho cost", "Flipkart cost", "Loose bag", "Bubble", "Box", "Meesho bag", "Flipkart bag", "Tape"],
          rows: filtered.map((r) => [r.sku, r.category, r.meesho ?? "", r.flipkart ?? "", r.loose, r.bubble, r.box, r.meeshoBag, r.flipkartBag, r.tape]) };

  return (
    <>
      <PageHeader
        title="Packaging"
        subtitle={<>Every order carries {rupees(flatTotal)} of flat cost{flatPerOrder.length ? <> &mdash; {flatPerOrder.map((f) => `${f.size} ${rupees(f.rate)}`).join(" + ")}</> : null}. Packaging never enters sales or finance totals.</>}
        actions={<ExportButtons build={exportTable} />}
      />

      <Card className="mb-4">
        <CardBody className="space-y-3">
          <TabStrip value={tab} onChange={setTab} tabs={[
            { value: "skus", label: "Master SKU packaging", count: rows.length },
            { value: "materials", label: "Material rates", count: materials.length },
          ]} />
          {tab === "skus" && (
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative min-w-52 flex-1">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-400" />
                <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search SKU" className="h-8 pl-8 text-[13px]" />
              </div>
              <Select value={category} onChange={(e) => setCategory(e.target.value)} className="h-8 w-40 text-[13px]">
                <option value="">All categories</option>
                {CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
              </Select>
              <Select value={state} onChange={(e) => setState(e.target.value as "" | "set" | "missing")} className="h-8 w-48 text-[13px]">
                <option value="">All packaging</option>
                <option value="set">Recipe saved</option>
                <option value="missing">No recipe ({count(missing)})</option>
              </Select>
            </div>
          )}
        </CardBody>
      </Card>

      {tab === "skus" ? (
        <TableWrap>
          <Table>
            <thead><tr>
              <Th>SKU</Th><Th>Category</Th>
              <Th className="text-right">Meesho cost</Th><Th className="text-right">Flipkart cost</Th>
              <Th>Loose bag</Th><Th>Bubble (cm)</Th><Th>Box (inches)</Th>
              <Th>Meesho bag</Th><Th>Flipkart bag</Th><Th>Tape</Th>
            </tr></thead>
            <tbody>
              {filtered.map((r) => (
                <Tr key={r.sku}>
                  <Td><span className="sku font-medium">{r.sku}</span></Td>
                  <Td className="text-ink-600">{r.category}</Td>
                  <Td className="tabular text-right font-medium">{r.meesho == null ? <Badge tone="warn">Not set</Badge> : rupees(r.meesho)}</Td>
                  <Td className="tabular text-right font-medium">{r.flipkart == null ? "—" : rupees(r.flipkart)}</Td>
                  <Td className="text-ink-600">{dash(r.loose)}</Td>
                  <Td className="text-ink-600">{dash(r.bubble)}</Td>
                  <Td className="text-ink-600">{dash(r.box)}</Td>
                  <Td className="text-ink-600">{dash(r.meeshoBag)}</Td>
                  <Td className="text-ink-600">{dash(r.flipkartBag)}</Td>
                  <Td className="text-ink-600">{dash(r.tape)}</Td>
                </Tr>
              ))}
              {!filtered.length ? <Empty colSpan={10} /> : null}
            </tbody>
          </Table>
        </TableWrap>
      ) : (
        <TableWrap>
          <Table>
            <thead><tr><Th>Type</Th><Th>Size</Th><Th>Priced as</Th><Th className="text-right">Cost per use</Th><Th>Worked out from</Th></tr></thead>
            <tbody>
              {materials.map((m) => (
                <Tr key={m.id}>
                  <Td>{MATERIAL_LABELS[m.kind]}</Td>
                  <Td><span className="sku">{m.size}</span></Td>
                  <Td>
                    {m.mode === "kg" ? <Badge>Per kg / roll pack</Badge>
                      : m.mode === "roll" ? <Badge>Bubble roll</Badge>
                      : <Badge tone="neutral">Per piece</Badge>}
                  </Td>
                  <Td className="tabular text-right">
                    {m.unitRate == null ? "—"
                      : m.mode === "roll" ? `${rupees(m.unitRate, 6)} / cm²`
                      : rupees(m.unitRate, 4)}
                  </Td>
                  <Td className="text-[12px] text-ink-500">
                    {m.mode === "kg" && m.purchasePrice != null && m.piecesPerKg
                      ? `${rupees(m.purchasePrice)} ÷ ${count(m.piecesPerKg)} pieces`
                      : m.mode === "roll" && m.purchasePrice != null && m.rollWidthCm && m.rollLengthM
                      ? `${rupees(m.purchasePrice)} ÷ (${m.rollWidthCm} cm × ${m.rollLengthM} m)`
                      : "Entered directly"}
                  </Td>
                </Tr>
              ))}
              {!materials.length ? <Empty colSpan={5} /> : null}
            </tbody>
          </Table>
        </TableWrap>
      )}
    </>
  );
}
