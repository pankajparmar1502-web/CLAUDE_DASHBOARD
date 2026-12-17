"use client";
import { Fragment, useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Pencil, Plus, Search, Trash2, X } from "lucide-react";
import { PageHeader } from "@/components/page-header";
import { ExportButtons } from "@/components/export-buttons";
import { TabStrip } from "@/components/ui/tabs";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/input";
import { TableWrap, Table, Td, Tr, Empty } from "@/components/ui/table";
import { cn, count, rupees, rupeesTrim } from "@/lib/utils";
import { MATERIAL_KINDS, MATERIAL_LABELS, type MaterialKind, type RecipeItem } from "@/lib/packaging";
import { deleteMaterial, saveMaterial, saveRecipe } from "./actions";
import { useSaveNote } from "@/components/ui/save-note";

export type PackagingRow = {
  sku: string; category: string; items: RecipeItem[];
  meesho: number | null; flipkart: number | null;
  loose: string; bubble: string; box: string; meeshoBag: string; flipkartBag: string; tape: string;
};
export type MaterialRow = {
  id: string; kind: MaterialKind; size: string; mode: "unit" | "kg" | "roll";
  unitRate: number | null; purchasePrice: number | null; piecesPerKg: number | null;
  rollWidthCm: number | null; rollLengthM: number | null;
  /** What the bag actually measures, where the size is a code like M1 or F3. */
  bagSize: string | null;
};

const CATEGORIES = ["Seeds", "Plants", "Chemicals", "Tools", "Media", "Irrigation", "Misc"];
/** The kinds a recipe can hold. Printing is charged once per order, not here. */
const RECIPE_KINDS = MATERIAL_KINDS.filter((k) => k !== "printing");
const dash = (v: string) => v || "—";

const MODE_LABELS: Record<"unit" | "kg" | "roll", string> = {
  unit: "Per piece", kg: "Per piece from pack", roll: "Bubble roll",
};

/** Column headings sit on two lines in a narrow column, as the old table did. */
function Th({ className, children }: { className?: string; children?: React.ReactNode }) {
  return (
    <th className={cn("sticky top-0 z-10 border-b border-ink-200 bg-ink-100/80 px-3 py-3 align-bottom text-[13px] font-semibold text-ink-800 backdrop-blur", className)}>
      {children}
    </th>
  );
}

export function PackagingView({ rows, materials, printing }: {
  rows: PackagingRow[]; materials: MaterialRow[]; printing: number;
}) {
  const router = useRouter();
  const [, startTransition] = useTransition();
  const [tab, setTab] = useState<"skus" | "materials">("skus");
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("");
  const [state, setState] = useState<"" | "set" | "missing">("");
  const [editSku, setEditSku] = useState<PackagingRow | null>(null);
  /** Materials under their type, in the order the kinds are declared. */
  const materialsByKind = useMemo(() => {
    const byKind = new Map<MaterialKind, typeof materials>();
    for (const m of materials) {
      const list = byKind.get(m.kind) ?? [];
      list.push(m);
      byKind.set(m.kind, list);
    }
    return MATERIAL_KINDS.filter((k) => byKind.has(k)).map((k) => [k, byKind.get(k)!] as const);
  }, [materials]);

  const [editMaterial, setEditMaterial] = useState<MaterialRow | "new" | null>(null);
  const [note, setNote, flash] = useSaveNote();

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return rows.filter((r) =>
      (!category || r.category === category) &&
      (!state || (state === "set" ? r.items.length > 0 : r.items.length === 0)) &&
      (!q || r.sku.toLowerCase().includes(q)));
  }, [rows, query, category, state]);

  const missing = rows.filter((r) => !r.items.length).length;

  const after = (r: { ok: boolean; message: string }) => {
    setNote({ ok: r.ok, text: r.message });
    if (r.ok) {
      setEditSku(null);
      setEditMaterial(null);
      startTransition(() => router.refresh());
    }
  };

  const exportTable = () =>
    tab === "materials"
      ? { title: "Material Rates", name: "packaging-materials",
          columns: ["Type", "Size", "Measures", "Priced as", "Cost per use"],
          rows: materials.map((m) => [MATERIAL_LABELS[m.kind], m.size, m.bagSize ?? "", m.mode, m.unitRate ?? ""]) }
      : { title: "Master SKU Packaging", name: "packaging-costs",
          columns: ["SKU", "Category", "Meesho final cost", "Flipkart final cost", "Loose bag", "Bubble (cm)", "Box (inches)", "Meesho bag", "Flipkart bag", "Printing Label", "Tape"],
          rows: filtered.map((r) => [r.sku, r.category, r.meesho ?? "", r.flipkart ?? "", r.loose, r.bubble, r.box, r.meeshoBag, r.flipkartBag, rupees(printing), r.tape]) };

  return (
    <>
      <PageHeader
        title="Packaging"
        actions={
          <>
            <ExportButtons build={exportTable} />
            <Button variant="primary" onClick={() => setEditMaterial("new")}>
              <Plus className="h-4 w-4" strokeWidth={2} /> Add material
            </Button>
          </>
        }
      />

      {flash}
      {note ? (
        <div className={note.ok ? "mb-3 rounded-card bg-ok-bg px-3 py-2 text-[13px] text-ok" : "mb-3 rounded-card bg-danger-bg px-3 py-2 text-[13px] text-danger"}>{note.text}</div>
      ) : null}

      <TabStrip
        className="mb-4"
        value={tab}
        onChange={setTab}
        tabs={[
          { value: "skus", label: `Master SKU Packaging (${count(rows.length)})` },
          { value: "materials", label: `Material Rates (${count(materials.length)})` },
        ]}
      />

      {tab === "skus" ? (
        <>
          <div className="mb-4 flex flex-wrap items-center gap-3">
            <div className="relative w-full sm:w-72">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-400" />
              <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search SKU" className="h-10 pl-9" />
            </div>
            <Select value={category} onChange={(e) => setCategory(e.target.value)} className="h-10 w-48">
              <option value="">All categories</option>
              {CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
            </Select>
            <Select value={state} onChange={(e) => setState(e.target.value as "" | "set" | "missing")} className="h-10 w-48">
              <option value="">All packaging</option>
              <option value="set">Recipe saved</option>
              <option value="missing">No recipe ({count(missing)})</option>
            </Select>
          </div>

          <TableWrap>
            <Table>
              <thead><tr>
                <Th>SKU</Th>
                <Th>Category</Th>
                <Th>Meesho<br />final cost</Th>
                <Th>Flipkart<br />final cost</Th>
                <Th>Loose bag</Th>
                <Th>Bubble (cm)</Th>
                <Th>Box (inches)</Th>
                <Th>Meesho<br />bag</Th>
                <Th>Flipkart bag</Th>
                <Th>Printing<br />Label</Th>
                <Th>Tape</Th>
                <Th />
              </tr></thead>
              <tbody>
                {filtered.map((r) => (
                  <Tr key={r.sku}>
                    <Td>
                      <span className="text-ink-500">({r.category.slice(0, 1).toUpperCase()})</span>{" "}
                      <span className="sku">{r.sku}</span>
                    </Td>
                    <Td className="text-ink-600">{r.category}</Td>
                    <Td className="tabular font-semibold">{r.meesho == null ? "—" : rupees(r.meesho)}</Td>
                    <Td className="tabular font-semibold">{r.flipkart == null ? "—" : rupees(r.flipkart)}</Td>
                    <Td className="text-ink-600">{dash(r.loose)}</Td>
                    <Td className="text-ink-600">{dash(r.bubble)}</Td>
                    <Td className="text-ink-600">{dash(r.box)}</Td>
                    <Td className="text-ink-600">{dash(r.meeshoBag)}</Td>
                    <Td className="text-ink-600">{dash(r.flipkartBag)}</Td>
                    <Td className="whitespace-nowrap text-ink-600">1 pcs · {rupees(printing)}</Td>
                    <Td className="text-ink-600">{dash(r.tape)}</Td>
                    <Td className="text-right">
                      <Button size="sm" onClick={() => setEditSku(r)}>
                        <Pencil className="h-4 w-4" strokeWidth={1.75} /> Edit
                      </Button>
                    </Td>
                  </Tr>
                ))}
                {!filtered.length ? <Empty colSpan={12} /> : null}
              </tbody>
            </Table>
          </TableWrap>
        </>
      ) : (
        /* One small table per type, laid out side by side. Fifty-five rates in
           a single full-width table meant two words a row and a great deal of
           white space; three narrow tables to a screen put the whole lot where
           it can be compared. */
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {materialsByKind.map(([kind, group]) => {
            // The mode is the same for every row of most types, so it is said
            // once in the heading and repeated per row only where it varies.
            const modes = new Set(group.map((m) => m.mode));
            const mixed = modes.size > 1;
            return (
              <div key={kind} className="overflow-hidden rounded-card border border-ink-200 bg-white">
                <div className="flex items-baseline gap-2 border-b border-ink-200 bg-ink-50 px-3 py-2">
                  <span className="text-[12px] font-semibold uppercase tracking-[0.08em] text-ink-700">
                    {MATERIAL_LABELS[kind]}
                  </span>
                  <span className="text-[11px] text-ink-500">{count(group.length)}</span>
                  {!mixed ? (
                    <span className="ml-auto text-[11px] text-ink-500">{MODE_LABELS[[...modes][0]]}</span>
                  ) : null}
                </div>
                <table className="w-full text-[13px]">
                  <tbody>
                    {group.map((m) => (
                      <tr key={m.id} className="border-b border-ink-100 last:border-0 hover:bg-ink-50/60">
                        <td className="px-3 py-1.5">
                          <span className="sku">{m.size}</span>
                          {m.bagSize ? <span className="ml-1.5 text-[11px] text-ink-500">{m.bagSize}</span> : null}
                          {mixed ? <span className="ml-1.5 text-[11px] text-ink-400">{MODE_LABELS[m.mode]}</span> : null}
                        </td>
                        <td className="tabular whitespace-nowrap px-2 py-1.5 text-right font-medium">
                          {m.unitRate == null ? "—"
                            : m.mode === "roll" ? `${rupeesTrim(m.unitRate, 6)}/cm²`
                            : rupeesTrim(m.unitRate)}
                        </td>
                        <td className="whitespace-nowrap py-1.5 pr-2 text-right">
                          <button onClick={() => setEditMaterial(m)} title={`Edit ${m.size}`}
                            className="align-middle text-ink-400 transition-colors hover:text-brand-700">
                            <Pencil className="h-3.5 w-3.5" strokeWidth={1.75} />
                          </button>
                          <button
                            className="ml-2 align-middle text-ink-400 transition-colors hover:text-danger"
                            title={`Delete ${m.size}`}
                            onClick={async () => {
                              if (!window.confirm(`Delete ${MATERIAL_LABELS[m.kind]} ${m.size}? Any recipe using it loses its cost.`)) return;
                              after(await deleteMaterial(m.id));
                            }}
                          ><Trash2 className="h-3.5 w-3.5" strokeWidth={1.75} /></button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            );
          })}
          {!materials.length ? (
            <p className="text-[13px] text-ink-500">No materials yet.</p>
          ) : null}
        </div>
      )}

      {editSku ? (
        <RecipeDialog row={editSku} materials={materials} onClose={() => setEditSku(null)} onDone={after} />
      ) : null}

      {editMaterial ? (
        <MaterialDialog
          material={editMaterial === "new" ? null : editMaterial}
          onClose={() => setEditMaterial(null)}
          onDone={after}
        />
      ) : null}
    </>
  );
}

/* ----------------------------------------------------------------- dialogs */

function Dialog({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-ink-900/40 p-4 sm:p-8" onClick={onClose}>
      <div className="w-full max-w-xl rounded-card border border-ink-200 bg-white shadow-xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between gap-3 border-b border-ink-200 px-4 py-3">
          <h3 className="text-[15px] font-semibold text-ink-900">{title}</h3>
          <button onClick={onClose} className="text-ink-400 transition-colors hover:text-ink-900" aria-label="Close">
            <X className="h-4 w-4" strokeWidth={2} />
          </button>
        </div>
        <div className="p-4">{children}</div>
      </div>
    </div>
  );
}

function RecipeDialog({ row, materials, onClose, onDone }: {
  row: PackagingRow; materials: MaterialRow[]; onClose: () => void;
  onDone: (r: { ok: boolean; message: string }) => void;
}) {
  const [items, setItems] = useState<RecipeItem[]>(row.items);
  const [busy, setBusy] = useState(false);

  const byKind = (kind: MaterialKind) => materials.filter((m) => m.kind === kind);
  const pick = (kind: MaterialKind) => {
    const ids = new Set(byKind(kind).map((m) => m.id));
    return items.find((i) => ids.has(i.material_id));
  };

  function set(kind: MaterialKind, next: RecipeItem | null) {
    const ids = new Set(byKind(kind).map((m) => m.id));
    setItems((cur) => [...cur.filter((i) => !ids.has(i.material_id)), ...(next ? [next] : [])]);
  }

  return (
    <Dialog title={row.sku} onClose={onClose}>
      <div className="space-y-3">
        {RECIPE_KINDS.map((kind) => {
          const options = byKind(kind);
          const chosen = pick(kind);
          const material = options.find((m) => m.id === chosen?.material_id);
          return (
            <div key={kind} className="grid grid-cols-[9rem_1fr_5rem] items-center gap-2">
              <span className="text-[13px] text-ink-600">{MATERIAL_LABELS[kind]}</span>
              <Select
                value={chosen?.material_id ?? ""}
                onChange={(e) => set(kind, e.target.value ? { material_id: e.target.value, quantity: chosen?.quantity ?? 1, ...(chosen?.width_cm ? { width_cm: chosen.width_cm, length_cm: chosen.length_cm } : {}) } : null)}
                className="h-9 text-[13px]"
              >
                <option value="">—</option>
                {options.map((m) => <option key={m.id} value={m.id}>{m.size}</option>)}
              </Select>
              <Input
                type="number" min="1" step="1"
                value={chosen?.quantity ?? ""}
                disabled={!chosen}
                onChange={(e) => chosen && set(kind, { ...chosen, quantity: Math.max(1, Number(e.target.value) || 1) })}
                className="h-9 text-[13px]"
                placeholder="pcs"
              />
              {material?.mode === "roll" && chosen ? (
                <div className="col-span-3 grid grid-cols-[9rem_1fr_1fr] items-center gap-2">
                  <span className="text-[13px] text-ink-500">Cut size</span>
                  <Input type="number" min="0" step="0.5" value={chosen.width_cm ?? ""} placeholder="width cm"
                    onChange={(e) => set(kind, { ...chosen, width_cm: Number(e.target.value) || undefined })} className="h-9 text-[13px]" />
                  <Input type="number" min="0" step="0.5" value={chosen.length_cm ?? ""} placeholder="length cm"
                    onChange={(e) => set(kind, { ...chosen, length_cm: Number(e.target.value) || undefined })} className="h-9 text-[13px]" />
                </div>
              ) : null}
            </div>
          );
        })}

        <div className="flex justify-end gap-2 pt-2">
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" disabled={busy} onClick={async () => {
            setBusy(true);
            onDone(await saveRecipe(row.sku, items));
            setBusy(false);
          }}>{busy ? "Saving…" : "Save"}</Button>
        </div>
      </div>
    </Dialog>
  );
}

function MaterialDialog({ material, onClose, onDone }: {
  material: MaterialRow | null; onClose: () => void;
  onDone: (r: { ok: boolean; message: string }) => void;
}) {
  const [mode, setMode] = useState<"unit" | "kg" | "roll">(material?.mode ?? "unit");
  const [busy, setBusy] = useState(false);

  return (
    <Dialog title={material ? `${MATERIAL_LABELS[material.kind]} ${material.size}` : "Add material"} onClose={onClose}>
      <form
        action={async (form) => {
          setBusy(true);
          onDone(await saveMaterial(form));
          setBusy(false);
        }}
        className="space-y-3"
      >
        {material ? <input type="hidden" name="id" value={material.id} /> : null}

        <div className="grid grid-cols-2 gap-2">
          <label className="block">
            <span className="mb-1 block text-xs font-medium text-ink-600">Type</span>
            <Select name="kind" defaultValue={material?.kind ?? "loose"} className="h-9 text-[13px]">
              {MATERIAL_KINDS.map((k) => <option key={k} value={k}>{MATERIAL_LABELS[k]}</option>)}
            </Select>
          </label>
          <label className="block">
            <span className="mb-1 block text-xs font-medium text-ink-600">Size</span>
            <Input name="size" defaultValue={material?.size ?? ""} placeholder="e.g. 6 × 8, M1, 10*7*3" className="h-9 text-[13px]" />
          </label>
          <label className="block">
            <span className="mb-1 block text-xs font-medium text-ink-600">Measures (optional)</span>
            <Input name="bag_size" defaultValue={material?.bagSize ?? ""} placeholder="e.g. 6.5 × 8"
              className="h-9 text-[13px]" />
          </label>
        </div>

        <label className="block">
          <span className="mb-1 block text-xs font-medium text-ink-600">Priced as</span>
          <Select name="pricing_mode" value={mode} onChange={(e) => setMode(e.target.value as "unit" | "kg" | "roll")} className="h-9 text-[13px]">
            <option value="unit">Per piece</option>
            <option value="kg">Per piece from pack</option>
            <option value="roll">Bubble roll</option>
          </Select>
        </label>

        {mode === "unit" ? (
          <label className="block">
            <span className="mb-1 block text-xs font-medium text-ink-600">Price per piece (₹)</span>
            <Input name="rate" type="number" min="0" step="0.0001" defaultValue={material?.unitRate ?? ""} className="h-9 text-[13px]" />
          </label>
        ) : mode === "kg" ? (
          <div className="grid grid-cols-2 gap-2">
            <label className="block">
              <span className="mb-1 block text-xs font-medium text-ink-600">Pack price (₹)</span>
              <Input name="purchase_price" type="number" min="0" step="0.01" defaultValue={material?.purchasePrice ?? ""} className="h-9 text-[13px]" />
            </label>
            <label className="block">
              <span className="mb-1 block text-xs font-medium text-ink-600">Pieces in the pack</span>
              <Input name="pieces_per_kg" type="number" min="1" step="1" defaultValue={material?.piecesPerKg ?? ""} className="h-9 text-[13px]" />
            </label>
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            <label className="block">
              <span className="mb-1 block text-xs font-medium text-ink-600">Roll price (₹)</span>
              <Input name="purchase_price" type="number" min="0" step="0.01" defaultValue={material?.purchasePrice ?? ""} className="h-9 text-[13px]" />
            </label>
            <label className="block">
              <span className="mb-1 block text-xs font-medium text-ink-600">Width (cm)</span>
              <Input name="roll_width_cm" type="number" min="0" step="1" defaultValue={material?.rollWidthCm ?? ""} className="h-9 text-[13px]" />
            </label>
            <label className="block">
              <span className="mb-1 block text-xs font-medium text-ink-600">Length (m)</span>
              <Input name="roll_length_m" type="number" min="0" step="1" defaultValue={material?.rollLengthM ?? ""} className="h-9 text-[13px]" />
            </label>
          </div>
        )}

        <div className="flex justify-end gap-2 pt-2">
          <Button type="button" onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="primary" disabled={busy}>{busy ? "Saving…" : material ? "Save" : "Add"}</Button>
        </div>
      </form>
    </Dialog>
  );
}
