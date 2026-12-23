"use client";
import { Fragment, useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Plus, Search, Trash2 } from "lucide-react";
import { PageHeader } from "@/components/page-header";
import { SyncPhotosButton } from "@/components/sync-photos-button";
import { DateRangePicker } from "@/components/date-range";
import { ExportButtons } from "@/components/export-buttons";
import { Donut, ProgressRows, StackedRows } from "@/components/ui/charts";
import { SkuPicker } from "@/components/ui/sku-picker";
import { useProductGroups, ProductName, PerSize } from "@/components/ui/product-group";
import { Card, CardBody, CardHeader, CardTitle } from "@/components/ui/card";
import { TabStrip } from "@/components/ui/tabs";
import { Switch } from "@/components/ui/switch";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/input";
import { TableWrap, Table, Th, Td, Tr, Empty } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { count } from "@/lib/utils";
import type { RangeKey } from "@/lib/ist";
import type { Gap } from "@/lib/listing-kit";
import { addMasterSku, deleteMasterSku, setFlipkartMapping, setShopOnly, setProductGroup, setSkuWeight, mapRawSku } from "./actions";
import { useSaveNote } from "@/components/ui/save-note";

export type MasterRow = {
  code: string; category: string; shopOnly: boolean;
  /** The product this size belongs to, or null when the SKU stands alone. */
  product: string | null;
  orders: number; units: number;
  /** What the parcel weighs, in grams, once somebody has weighed it. */
  weightG: number | null;
  merged: number; photos: number; priced: boolean; gaps: Gap[];
  flipkart: "mapping" | "own" | "";
};
export type MergedRow = { raw: string; master: string; flipkartMapping: boolean; category: string };
type Unmatched = { sku: string; orders: number; platforms: string; listedOn: string; flipkart: "mapping" | "own" | "" };
type Tab = "masters" | "unmatched" | "merged";

/**
 * Where a SKU sits on Flipkart, read off the imported listing sheet: on
 * Flipkart's own mapping (mapping margin applies), on our own listing, or not
 * listed there at all.
 */
function FlipkartTag({ value, firms }: { value: "mapping" | "own" | ""; firms?: string }) {
  if (!value) return <span className="text-ink-400">—</span>;
  return (
    <span className="inline-flex items-center gap-1.5" title={firms || undefined}>
      <Badge tone={value === "mapping" ? "ok" : "neutral"}>
        {value === "mapping" ? "Flipkart mapping" : "Own listing"}
      </Badge>
      {firms ? <span className="text-[11px] text-ink-500">{firms}</span> : null}
    </span>
  );
}

/** One Master SKU — one size — whether it stands alone or sits under a product. */
function MasterTr({ r, after, indent = false, groups = [] }: {
  r: MasterRow; after: (res: { ok: boolean; message: string }) => void;
  indent?: boolean; groups?: string[];
}) {
  return (
    <Tr className={indent ? "bg-ink-50/50" : ""}>
      <Td className={indent ? "pl-9" : undefined}><span className="sku font-medium">{r.code}</span></Td>
      <Td className="text-ink-600">{r.category}</Td>
      <Td><GroupCell code={r.code} value={r.product} groups={groups} after={after} /></Td>
      <Td><WeightCell code={r.code} value={r.weightG} after={after} /></Td>
      <Td>
        <Switch checked={r.shopOnly} label={`Shop only: ${r.code}`}
          onChange={async (v) => after(await setShopOnly(r.code, v))} />
      </Td>
      <Td className="tabular text-right">{count(r.orders)}</Td>
      <Td className="tabular text-right text-ink-600">{count(r.units)}</Td>
      <Td className="tabular text-right text-ink-600">{count(r.merged)}</Td>
      <Td className="tabular text-right text-ink-600">{count(r.photos)}</Td>
      <Td><FlipkartTag value={r.flipkart} /></Td>
      <Td>
        {/* A shop-only SKU is never listed on a marketplace, so asking it for a
            title, photos or a shipping size is noise. It says so plainly. */}
        {r.shopOnly
          ? <Badge tone="neutral">Not listed</Badge>
          : r.gaps.length === 0
            ? <Badge tone="ok">Complete</Badge>
            : <span className="flex flex-wrap gap-1">{r.gaps.map((g) => <Badge key={g} tone="warn">{g}</Badge>)}</span>}
      </Td>
      {/* The last column is the one the row is acted on from, so it keeps its
          width and stays on one line: with the weight column added, "Listing
          Kit" wrapped and then slid off the edge of the scrolling table. */}
      <Td className="whitespace-nowrap text-right">
        <a
          href={`/listing-kit?sku=${encodeURIComponent(r.code)}`}
          className="mr-3 whitespace-nowrap text-[12px] font-medium text-brand-700 hover:underline"
        >Listing Kit</a>
        <button
          className="text-ink-400 transition-colors hover:text-danger"
          title={`Delete ${r.code}`}
          onClick={async () => {
            if (!window.confirm(`Delete ${r.code}? Its mappings, pricing and packaging go with it.`)) return;
            after(await deleteMasterSku(r.code));
          }}
        ><Trash2 className="h-4 w-4" strokeWidth={1.75} /></button>
      </Td>
    </Tr>
  );
}

/**
 * The product a size belongs to, editable in place. Typing an existing name
 * joins that group; clearing the box leaves it.
 */
function GroupCell({ code, value, groups, after }: {
  code: string; value: string | null; groups: string[];
  after: (res: { ok: boolean; message: string }) => void;
}) {
  const [draft, setDraft] = useState(value ?? "");
  const [busy, setBusy] = useState(false);
  const dirty = draft.trim() !== (value ?? "").trim();

  return (
    <span className="flex items-center gap-1">
      <Input list="master-product-groups" value={draft} onChange={(e) => setDraft(e.target.value)}
        placeholder="Not grouped" className="h-7 w-32 text-[12px]"
        onBlur={async () => {
          if (!dirty || busy) return;
          setBusy(true);
          after(await setProductGroup(code, draft));
          setBusy(false);
        }} />
      <datalist id="master-product-groups">
        {groups.map((g) => <option key={g} value={g} />)}
      </datalist>
      {dirty ? <span className="text-[11px] text-ink-400">unsaved</span> : null}
    </span>
  );
}

/**
 * The weight of one parcel, typed where the SKUs are listed.
 *
 * Both marketplaces ask for the dead weight on their listing form, and not
 * one SKU had it. Weighing is a warehouse job done in a batch, so the field
 * belongs in this list rather than one SKU at a time.
 */
function WeightCell({ code, value, after }: {
  code: string; value: number | null;
  after: (res: { ok: boolean; message: string }) => void;
}) {
  const [draft, setDraft] = useState(value === null ? "" : String(value));
  const [busy, setBusy] = useState(false);
  const dirty = draft.trim() !== (value === null ? "" : String(value));

  return (
    <span className="flex items-center gap-1">
      <Input value={draft} inputMode="numeric" onChange={(e) => setDraft(e.target.value)}
        placeholder="\u2014" className="h-7 w-20 text-[12px] tabular"
        onBlur={async () => {
          if (!dirty || busy) return;
          setBusy(true);
          after(await setSkuWeight(code, draft));
          setBusy(false);
        }} />
      {dirty ? <span className="text-[11px] text-ink-400">unsaved</span> : null}
    </span>
  );
}

const productOfMaster = (m: MasterRow) => m.product;
const codeOfMaster = (m: MasterRow) => m.code;

const CATEGORIES = ["Seeds", "Plants", "Chemicals", "Tools", "Media", "Irrigation", "Misc"];

/**
 * Choosing no longer maps on its own. Picking a master only fills the box;
 * Merge is what writes it — a stray click on a dropdown used to map a SKU
 * instantly, and undoing that means hunting it down on the Merged tab.
 */
function MergeCell({ sku, codes, onDone }: {
  sku: string; codes: string[]; onDone: (r: { ok: boolean; message: string }) => void;
}) {
  const [chosen, setChosen] = useState("");
  const [busy, setBusy] = useState(false);

  return (
    <div className="flex items-center gap-2">
      <SkuPicker
        className="w-full sm:w-64"
        options={codes.map((code) => ({ code }))}
        value={chosen}
        near={sku}
        onPick={setChosen}
        placeholder="Search Master SKU…"
      />
      <Button
        size="sm"
        variant={chosen ? "primary" : "outline"}
        disabled={!chosen || busy}
        onClick={async () => {
          setBusy(true);
          onDone(await mapRawSku(sku, chosen));
          setBusy(false);
          setChosen("");
        }}
      >{busy ? "Merging…" : "Merge"}</Button>
    </div>
  );
}

export function SkusView(props: {
  rangeKey: RangeKey; from: string; to: string; initialTab: string;
  masters: MasterRow[]; merged: MergedRow[]; unmatched: Unmatched[]; masterCodes: string[];
}) {
  const router = useRouter();
  const [, startTransition] = useTransition();
  const [tab, setTab] = useState<Tab>((["masters", "unmatched", "merged"].includes(props.initialTab) ? props.initialTab : "masters") as Tab);
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("");
  const [channel, setChannel] = useState<"" | "ecom" | "shop">("");
  const [listing, setListing] = useState<"" | "pending" | "complete">("");
  const [sort, setSort] = useState<"orders" | "code">("orders");
  const [note, setNote, flash] = useSaveNote();
  const [newCode, setNewCode] = useState("");
  const [newCategory, setNewCategory] = useState("Seeds");

  const refresh = () => startTransition(() => router.refresh());
  const after = (r: { ok: boolean; message: string }) => { setNote({ ok: r.ok, text: r.message }); if (r.ok) refresh(); };

  const byCategory = useMemo(() => {
    const m = new Map<string, { skus: number; orders: number }>();
    for (const r of props.masters) {
      const e = m.get(r.category) ?? { skus: 0, orders: 0 };
      e.skus++; e.orders += r.orders;
      m.set(r.category, e);
    }
    return m;
  }, [props.masters]);

  // Every product name already in use, offered as suggestions so a size is
  // joined to an existing group rather than spelling a new one by accident.
  const productGroups = [...new Set(props.masters.map((m) => m.product).filter((v): v is string => !!v))].sort();

  const ecomCount = props.masters.filter((m) => !m.shopOnly).length;
  const shopCount = props.masters.length - ecomCount;
  const pendingCount = props.masters.filter((m) => !m.shopOnly && m.gaps.length > 0).length;
  const masters = useMemo(() => {
    const q = query.trim().toLowerCase();
    const out = props.masters.filter((r) => {
      if (category && r.category !== category) return false;
      if (channel === "ecom" && r.shopOnly) return false;
      if (channel === "shop" && !r.shopOnly) return false;
      if (listing === "pending" && r.gaps.length === 0) return false;
      if (listing === "complete" && r.gaps.length > 0) return false;
      return !q || r.code.toLowerCase().includes(q);
    });
    out.sort((a, b) => (sort === "orders" ? b.orders - a.orders || a.code.localeCompare(b.code) : a.code.localeCompare(b.code)));
    return out;
  }, [props.masters, query, category, channel, listing, sort]);

  // What the list reads as once sizes are folded in: a product for each family,
  // plus every SKU that belongs to no family.
  const {
    groups: masterGroups, grouped, setGrouped, products: productCount, isOpen, toggle,
  } = useProductGroups(masters, productOfMaster, codeOfMaster, props.masters);

  const merged = useMemo(() => {
    const q = query.trim().toLowerCase();
    return props.merged.filter((m) =>
      (!category || m.category === category) &&
      (!q || m.raw.toLowerCase().includes(q) || m.master.toLowerCase().includes(q)));
  }, [props.merged, query, category]);

  const exportTable = () => {
    if (tab === "merged") {
      return { title: "Merged SKUs", name: "merged-skus",
        columns: ["Listed SKU", "Master SKU", "Category", "Flipkart mapping"],
        rows: merged.map((m) => [m.raw, m.master, m.category, m.flipkartMapping ? "Yes" : "No"]) };
    }
    if (tab === "unmatched") {
      return { title: "Unmatched SKUs", name: "unmatched-skus",
        columns: ["SKU", "Orders", "Seen on", "Listed for firms", "Flipkart listing"],
        rows: props.unmatched.map((u) => [u.sku, u.orders, u.platforms, u.listedOn,
          u.flipkart === "mapping" ? "Flipkart mapping" : u.flipkart === "own" ? "Own listing" : ""]) };
    }
    return { title: "Master SKUs", name: "master-skus",
      columns: ["Master SKU", "Product", "Category", "Shop / B2B only", "Orders", "Units", "Merged SKUs", "Photos", "Pricing saved", "Flipkart listing", "Listing data pending"],
      rows: masters.map((r) => [r.code, r.product ?? "", r.category, r.shopOnly ? "Yes" : "No", r.orders, r.units, r.merged, r.photos, r.priced ? "Yes" : "No",
        r.flipkart === "mapping" ? "Flipkart mapping" : r.flipkart === "own" ? "Own listing" : "",
        r.shopOnly ? "Not listed" : r.gaps.join(", ") || "Complete"]) };
  };

  /**
   * Readiness of the catalogue. A Master SKU is counted once, under the first
   * thing it is short of, so the ring adds up to the catalogue rather than
   * counting a SKU missing three things three times.
   */
  const readiness = useMemo(() => {
    const ecom = props.masters.filter((m) => !m.shopOnly);
    let ready = 0, noPhotos = 0, noPrice = 0, noContent = 0;
    for (const m of ecom) {
      if (m.gaps.includes("Product photos")) noPhotos++;
      else if (!m.priced) noPrice++;
      else if (m.gaps.length) noContent++;
      else ready++;
    }
    return {
      total: ecom.length,
      slices: [
        { name: "Ready to list", value: ready, colour: "#3c5a24" },
        { name: "No photos", value: noPhotos, colour: "#b4401a" },
        { name: "No price", value: noPrice, colour: "#b8923f" },
        { name: "Content missing", value: noContent, colour: "#6d5bb5" },
      ],
    };
  }, [props.masters]);

  /** How many are done on each requirement, each read against the same whole. */
  const completeness = useMemo(() => {
    const ecom = props.masters.filter((m) => !m.shopOnly);
    const done = (gap: string) => ecom.filter((m) => !m.gaps.includes(gap as never)).length;
    return {
      total: ecom.length,
      rows: [
        { name: "Product photos", done: done("Product photos") },
        { name: "Title", done: done("Title") },
        { name: "Description", done: done("Description") },
        { name: "Keywords", done: done("Keywords") },
        { name: "Shipping size", done: done("Shipping size") },
        { name: "Price saved", done: ecom.filter((m) => m.priced).length },
      ],
    };
  }, [props.masters]);

  /** Category by category, how much of it is ready and how much is not. */
  const readyByCategory = useMemo(() => props.masters
    .filter((m) => !m.shopOnly)
    .reduce((rows, m) => {
      const name = m.category || "Uncategorized";
      let row = rows.find((r) => r.name === name);
      if (!row) { row = { name, parts: [{ key: "Ready", value: 0 }, { key: "Needs work", value: 0 }] }; rows.push(row); }
      const slot = row.parts[m.gaps.length || !m.priced ? 1 : 0];
      if (slot) slot.value += 1;
      return rows;
    }, [] as { name: string; parts: { key: string; value: number }[] }[]),
  [props.masters]);

  return (
    <>
      <PageHeader
        title="SKUs"
        subtitle="Master SKUs, the listed SKUs merged into them, and what each one still needs"
        actions={<><SyncPhotosButton /><ExportButtons build={exportTable} /></>}
      />

      {flash}
      {note ? (
        <div className={note.ok ? "mb-3 rounded-card bg-ok-bg px-3 py-2 text-[13px] text-ok" : "mb-3 rounded-card bg-danger-bg px-3 py-2 text-[13px] text-danger"}>
          {note.text}
        </div>
      ) : null}

      {tab === "masters" && (
        <Card className="mb-3">
          <CardBody>
            <form
              action={async (fd) => after(await addMasterSku(fd))}
              className="flex flex-wrap items-end gap-2"
            >
              <div className="min-w-56 flex-1">
                <Input name="code" value={newCode} onChange={(e) => setNewCode(e.target.value)}
                  placeholder='New Master SKU, for example (T) SICKLE' className="h-9" />
              </div>
              <Select name="category" value={newCategory} onChange={(e) => setNewCategory(e.target.value)} className="w-40">
                {CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
              </Select>
              <Button type="submit" variant="primary"><Plus className="h-4 w-4" strokeWidth={2} /> Add</Button>
            </form>
          </CardBody>
        </Card>
      )}

      <Card className="mb-4">
        <CardBody className="space-y-3">
          <TabStrip value={tab} onChange={setTab} tabs={[
            { value: "masters", label: "Master SKUs", count: props.masters.length },
            { value: "unmatched", label: "Unmatched", count: props.unmatched.length },
            { value: "merged", label: "Merged", count: props.merged.length },
          ]} />

          <div className="flex flex-wrap items-center gap-2">
            <Pill active={!category} onClick={() => setCategory("")}>
              All <span className="opacity-60">({count(props.masters.length)} SKU)</span>
            </Pill>
            {CATEGORIES.map((c) => {
              const e = byCategory.get(c);
              if (!e) return null;
              return (
                <Pill key={c} active={category === c} onClick={() => setCategory(category === c ? "" : c)}>
                  {c} <span className="opacity-60">({count(e.skus)} SKU &middot; {count(e.orders)} orders)</span>
                </Pill>
              );
            })}
          </div>

          {tab === "masters" && (
            <div className="flex flex-wrap items-center gap-2">
              <Pill active={!channel} onClick={() => setChannel("")}>All ({count(props.masters.length)})</Pill>
              <Pill active={channel === "ecom"} onClick={() => setChannel(channel === "ecom" ? "" : "ecom")}>E-commerce ({count(ecomCount)})</Pill>
              <Pill active={channel === "shop"} onClick={() => setChannel(channel === "shop" ? "" : "shop")}>Shop / B2B only ({count(shopCount)})</Pill>
              <span className="mx-1 h-4 w-px bg-ink-200" />
              <span className="text-[11px] uppercase tracking-wider text-ink-500">View</span>
              <Pill active={grouped} onClick={() => setGrouped(true)}>By product ({count(productCount)})</Pill>
              <Pill active={!grouped} onClick={() => setGrouped(false)}>Every SKU ({count(props.masters.length)})</Pill>
              <span className="mx-1 h-4 w-px bg-ink-200" />
              <span className="text-[11px] uppercase tracking-wider text-ink-500">Listing data</span>
              <Pill active={!listing} onClick={() => setListing("")}>All</Pill>
              <Pill active={listing === "pending"} onClick={() => setListing(listing === "pending" ? "" : "pending")}>Pending ({count(pendingCount)})</Pill>
              <Pill active={listing === "complete"} onClick={() => setListing(listing === "complete" ? "" : "complete")}>Complete ({count(ecomCount - pendingCount)})</Pill>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative min-w-56 flex-1">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-400" />
              <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search SKU" className="h-8 pl-8 text-[13px]" />
            </div>
            <DateRangePicker range={props.rangeKey} from={props.from} to={props.to} showDates={false} />
            <Select value={sort} onChange={(e) => setSort(e.target.value as "orders" | "code")} className="h-8 w-44 text-[13px]">
              <option value="orders">Sort: most orders</option>
              <option value="code">Sort: SKU name</option>
            </Select>
          </div>
        </CardBody>
      </Card>

      {tab === "masters" && (
        <>
          <div className="mb-3 grid gap-3 lg:grid-cols-3">
            <Card>
              <CardHeader><CardTitle>Listing readiness</CardTitle></CardHeader>
              <CardBody>
                <Donut
                  slices={readiness.slices}
                  centreLabel="e-commerce Master SKUs"
                  centreValue={count(readiness.total)}
                />
              </CardBody>
            </Card>
            <Card>
              <CardHeader><CardTitle>What is filled in</CardTitle></CardHeader>
              <CardBody><ProgressRows rows={completeness.rows} total={completeness.total} /></CardBody>
            </Card>
            <Card>
              <CardHeader><CardTitle>By category</CardTitle></CardHeader>
              <CardBody>
                <StackedRows
                  rows={readyByCategory}
                  keys={["Ready", "Needs work"]}
                  colours={{ Ready: "#3c5a24", "Needs work": "#b8923f" }}
                  empty="No Master SKUs yet."
                />
              </CardBody>
            </Card>
          </div>

          <TableWrap>
            <Table>
              <thead><tr>
                <Th>Master SKU</Th><Th>Category</Th><Th>Product group</Th><Th>Weight (g)</Th><Th>Shop / B2B only</Th>
                <Th className="text-right">Orders</Th><Th className="text-right">Units</Th>
                <Th className="text-right">Merged</Th><Th className="text-right">Photos</Th>
                <Th>Flipkart</Th><Th>Listing data</Th><Th />
              </tr></thead>
              <tbody>
                {masterGroups.map((g) => {
                  if (!g.product) return <MasterTr key={g.key} r={g.rows[0]!} after={after} groups={productGroups} />;
                  const open = isOpen(g.product);
                  const orders = g.rows.reduce((a, r) => a + r.orders, 0);
                  const units = g.rows.reduce((a, r) => a + r.units, 0);
                  const photos = g.rows.reduce((a, r) => a + r.photos, 0);
                  const mergedCount = g.rows.reduce((a, r) => a + r.merged, 0);
                  const pending = g.rows.filter((r) => !r.shopOnly && r.gaps.length > 0).length;
                  const cats = [...new Set(g.rows.map((r) => r.category))];
                  return (
                    <Fragment key={g.key}>
                      <Tr className={open ? "bg-brand-50/40" : ""}>
                        <Td>
                          <ProductName product={g.product} sizes={g.rows.length} open={open} onToggle={() => toggle(g.product!)} />
                        </Td>
                        <Td className="text-ink-600">{cats.join(", ")}</Td>
                        <Td className="sku text-[12px] text-ink-500">{g.product}</Td>
                        <Td><PerSize /></Td>
                        <Td><PerSize /></Td>
                        <Td className="tabular text-right font-medium">{count(orders)}</Td>
                        <Td className="tabular text-right text-ink-600">{count(units)}</Td>
                        <Td className="tabular text-right text-ink-600">{count(mergedCount)}</Td>
                        <Td className="tabular text-right text-ink-600">{count(photos)}</Td>
                        <Td><PerSize /></Td>
                        <Td>
                          {pending === 0
                            ? <Badge tone="ok">Complete</Badge>
                            : <Badge tone="warn">{pending} of {g.rows.length} pending</Badge>}
                        </Td>
                        <Td />
                      </Tr>
                      {open ? g.rows.map((r) => <MasterTr key={r.code} r={r} after={after} indent groups={productGroups} />) : null}
                    </Fragment>
                  );
                })}
                {!masters.length ? <Empty colSpan={10}>No Master SKUs match these filters.</Empty> : null}
              </tbody>
            </Table>
          </TableWrap>
        </>
      )}

      {tab === "unmatched" && (
        <TableWrap>
          <Table>
            <thead><tr><Th>SKU</Th><Th className="text-right">Orders</Th><Th>Seen on</Th><Th>Flipkart listing</Th><Th>Merge into Master SKU</Th></tr></thead>
            <tbody>
              {props.unmatched.map((u) => (
                <Tr key={u.sku}>
                  <Td><span className="sku">{u.sku}</span></Td>
                  <Td className="tabular text-right">{u.orders ? count(u.orders) : "—"}</Td>
                  <Td className="text-ink-600">{u.platforms || (u.listedOn ? "Flipkart listing" : "—")}</Td>
                  <Td><FlipkartTag value={u.flipkart} firms={u.listedOn} /></Td>
                  <Td>
                    <MergeCell sku={u.sku} codes={props.masterCodes} onDone={after} />
                  </Td>
                </Tr>
              ))}
              {!props.unmatched.length ? <Empty colSpan={5}>Every dispatched and listed SKU is matched.</Empty> : null}
            </tbody>
          </Table>
        </TableWrap>
      )}

      {tab === "merged" && (
        <TableWrap>
          <Table>
            <thead><tr><Th>Listed SKU</Th><Th>Master SKU</Th><Th>Category</Th><Th>Flipkart mapping</Th></tr></thead>
            <tbody>
              {merged.map((m) => (
                <Tr key={m.raw}>
                  <Td><span className="sku">{m.raw}</span></Td>
                  <Td><span className="sku text-ink-600">{m.master}</span></Td>
                  <Td className="text-ink-600">{m.category || "—"}</Td>
                  <Td>
                    <div className="flex items-center gap-2">
                      <Switch checked={m.flipkartMapping} label={`Flipkart mapping: ${m.raw}`}
                        onChange={async (v) => after(await setFlipkartMapping(m.raw, v))} />
                      <span className="text-[11px] text-ink-500">{m.flipkartMapping ? "Mapping margin" : "Own listing"}</span>
                    </div>
                  </Td>
                </Tr>
              ))}
              {!merged.length ? <Empty colSpan={4} /> : null}
            </tbody>
          </Table>
        </TableWrap>
      )}
    </>
  );
}

function Pill({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      onClick={onClick}
      className={active
        ? "rounded-md border border-transparent bg-brand-700 px-2.5 py-1 text-[12px] font-medium text-white"
        : "rounded-md border border-ink-200 bg-white px-2.5 py-1 text-[12px] font-medium text-ink-600 hover:bg-ink-100 hover:text-ink-900"}
    >
      {children}
    </button>
  );
}
