"use client";
import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { ChevronDown, ChevronRight, Folder, Search, X } from "lucide-react";
import { PageHeader } from "@/components/page-header";
import { DateRangePicker } from "@/components/date-range";
import { SyncDriveButton } from "@/components/sync-drive-button";
import { ExportButtons } from "@/components/export-buttons";
import { SendPackingButton } from "@/components/send-packing-button";
import { Card, CardBody, CardHeader, CardTitle, StatCard } from "@/components/ui/card";
import {
  DailyTrend, FirmBars, Legend, MetricToggle, RankedBars, emptyTotals, PLATFORM_COLOUR,
  type DayColumn, type FirmRow, type Metric, type RankRow, type Totals,
} from "./dispatch-charts";
import { UnderlineTabs } from "@/components/ui/tabs";
import { AddCancelForm, AddReturnForm, AddShopSaleForm, type SkuOption } from "./mark-forms";
import { restoreForOrder, deleteShopSale } from "./actions";
import { Input, Select } from "@/components/ui/input";
import { TableWrap, Table, Th, Td, Tr, Empty } from "@/components/ui/table";
import { RiskBadge, Badge } from "@/components/ui/badge";
import { count, inr, rupees } from "@/lib/utils";
import { prettyDay, type RangeKey } from "@/lib/ist";
import type { ExportTable } from "@/lib/export";

export type ReportRow = {
  id: string; dispatch_date: string; order_date: string; platform: string; firm: string;
  order_number: string; customer: string; address: string; city: string; state: string;
  pincode: string; sku: string; master: string; category: string; size: string; color: string; hsn: string;
  qty: number; taxable: number; tax: number; amount: number; payment: string;
  awb: string; courier: string; risk: string; gstin: string; source: string; page: number;
  /** Distinct tracking numbers on this order number; more than one is flagged. */
  parcels: number;
};
export type ReturnRow = {
  id: string; orderId: string; received: string; order_number: string; awb: string; type: string;
  condition: string; platform: string; firm: string; sku: string; customer: string; amount: number;
};
export type ShopSaleRow = {
  id: string; sale_date: string; sku: string; category: string;
  qty: number; amount: number; customer_name: string | null; note: string | null;
};

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const monthName = (iso: string) => MONTHS[Number(iso.slice(5, 7)) - 1] ?? "";
type Tab = "orders" | "datewise" | "packing" | "exceptions" | "returns" | "shop";

type Node = { label: string; total: number; children: Map<string, Node> };
const node = (label: string): Node => ({ label, total: 0, children: new Map() });

function buildTree(rows: ReportRow[]): Node {
  const root = node("All folders");
  for (const r of rows) {
    if (!r.dispatch_date) continue;
    root.total++;
    const path = [r.dispatch_date.slice(0, 4), monthName(r.dispatch_date), r.platform || "Other", r.firm || "Unassigned"];
    let cursor = root;
    for (const part of path) {
      let next = cursor.children.get(part);
      if (!next) { next = node(part); cursor.children.set(part, next); }
      next.total++;
      cursor = next;
    }
  }
  return root;
}

/** Every branch path in the tree, so Collapse all knows what to close. */
function branchPaths(n: Node, path: string[] = [], into: string[] = []): string[] {
  if (n.children.size) {
    if (path.length) into.push(path.join("/"));
    for (const c of n.children.values()) branchPaths(c, [...path, c.label], into);
  }
  return into;
}

function TreeBranch({ node: n, path, selected, onSelect, depth, closed, toggle }: {
  node: Node; path: string[]; selected: string[]; onSelect: (p: string[]) => void; depth: number;
  closed: Set<string>; toggle: (key: string) => void;
}) {
  // Open unless it has been closed, so the platform and firm under each month
  // are visible without hunting for them.
  const key = path.join("/");
  const open = !closed.has(key);
  const isSelected = selected.length === path.length && selected.every((v, i) => v === path[i]);
  const onPath = path.every((v, i) => selected[i] === v);
  const children = [...n.children.values()];

  return (
    <div>
      <div
        className={`flex cursor-pointer items-center gap-1 rounded px-1.5 py-1 text-[13px] ${isSelected ? "bg-brand-50 font-medium text-brand-800" : onPath ? "text-ink-800" : "text-ink-600 hover:bg-ink-100"}`}
        style={{ paddingLeft: depth * 12 + 6 }}
        onClick={() => onSelect(isSelected ? path.slice(0, -1) : path)}
      >
        {children.length > 0 ? (
          <button
            onClick={(e) => { e.stopPropagation(); toggle(key); }}
            className="shrink-0 text-ink-400 hover:text-ink-700"
            aria-label={open ? "Collapse" : "Expand"}
          >
            {open ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
          </button>
        ) : <span className="w-3.5 shrink-0" />}
        <Folder className="h-3.5 w-3.5 shrink-0 text-ink-400" strokeWidth={1.75} />
        <span className="flex-1 truncate">{n.label}</span>
        <span className="tabular shrink-0 text-[11px] text-ink-500">{count(n.total)}</span>
      </div>
      {open && children.map((c) => (
        <TreeBranch key={c.label} node={c} path={[...path, c.label]} selected={selected} onSelect={onSelect} depth={depth + 1} closed={closed} toggle={toggle} />
      ))}
    </div>
  );
}

function UndoButton({ onClick, label, text = "Undo", confirm }: {
  onClick: () => Promise<{ ok: boolean; message: string }>;
  label: string; text?: string; confirm?: string;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  return (
    <button
      title={label}
      disabled={busy}
      className="text-[12px] font-medium text-ink-500 transition-colors hover:text-danger disabled:opacity-50"
      onClick={async () => {
        // A sale is deleted outright rather than kept and stamped, so it asks
        // first; an undo can itself be undone, so it does not.
        if (confirm && !window.confirm(confirm)) return;
        setBusy(true);
        const r = await onClick();
        setBusy(false);
        if (r.ok) router.refresh(); else window.alert(r.message);
      }}
    >{busy ? "…" : text}</button>
  );
}

function Pill({ active, onClick, children, title }: {
  active: boolean; onClick: () => void; children: React.ReactNode;
  /** Hover text, for a pill whose short label leaves something unsaid. */
  title?: string;
}) {
  return (
    <button
      onClick={onClick}
      title={title}
      className={active
        ? "rounded-md border border-transparent bg-brand-700 px-3 py-1.5 text-[13px] font-medium text-white"
        : "rounded-md border border-ink-200 bg-white px-3 py-1.5 text-[13px] font-medium text-ink-600 hover:bg-ink-100 hover:text-ink-900"}
    >{children}</button>
  );
}

export function ReportsView(props: {
  rangeKey: RangeKey; from: string; to: string;
  initialTab: string; initialQuery: string; initialRisk: string;
  rows: ReportRow[]; cancelled: ReportRow[]; returns: ReturnRow[]; shopSales: ShopSaleRow[];
  skuOptions: SkuOption[];
  driveRoot: string; lastSync: string | null;
}) {
  const { rows, cancelled, returns, shopSales } = props;
  const [tab, setTab] = useState<Tab>((["orders", "datewise", "packing", "exceptions", "returns", "shop"].includes(props.initialTab) ? props.initialTab : "orders") as Tab);
  const [query, setQuery] = useState(props.initialQuery);
  const [payment, setPayment] = useState("");
  const [risk, setRisk] = useState(props.initialRisk);
  const [folder, setFolder] = useState<string[]>([]);
  const [closed, setClosed] = useState<Set<string>>(new Set());
  const [trendMetric, setTrendMetric] = useState<Metric>("orders");
  const [summaryMetric, setSummaryMetric] = useState<Metric>("orders");
  const [pickedDay, setPickedDay] = useState<string | null>(null);
  const [skuMetric, setSkuMetric] = useState<Metric>("orders");
  const [stateMetric, setStateMetric] = useState<Metric>("orders");
  const [packCategory, setPackCategory] = useState("");
  // The search above the tabs looks through dispatched orders; a return is a
  // different record, with its own order number and AWB, so it gets its own.
  const [returnQuery, setReturnQuery] = useState("");
  const [packSort, setPackSort] = useState<"units-desc" | "units-asc" | "orders-desc" | "orders-asc">("units-desc");

  const tree = useMemo(() => buildTree(rows), [rows]);
  const toggleBranch = (key: string) =>
    setClosed((cur) => { const next = new Set(cur); if (!next.delete(key)) next.add(key); return next; });

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return rows.filter((r) => {
      if (payment && r.payment !== payment) return false;
      if (risk === "DUPLICATE") { if (r.parcels <= 1) return false; }
      else if (risk && r.risk !== risk) return false;
      if (folder.length) {
        const path = [r.dispatch_date.slice(0, 4), monthName(r.dispatch_date), r.platform || "Other", r.firm || "Unassigned"];
        if (!folder.every((v, i) => path[i] === v)) return false;
      }
      if (!q) return true;
      return (
        r.order_number.toLowerCase().includes(q) || r.customer.toLowerCase().includes(q) ||
        r.sku.toLowerCase().includes(q) || r.awb.toLowerCase().includes(q) ||
        r.pincode.includes(q) || r.city.toLowerCase().includes(q)
      );
    });
  }, [rows, query, payment, risk, folder]);

  const shownReturns = useMemo(() => {
    const q = returnQuery.trim().toLowerCase();
    if (!q) return returns;
    return returns.filter((r) => [
      r.order_number, r.awb, r.sku, r.customer, r.type, r.condition, r.platform, r.firm,
    ].some((v) => (v ?? "").toLowerCase().includes(q)));
  }, [returns, returnQuery]);

  const totals = useMemo(() => {
    let units = 0, revenue = 0, tax = 0, cod = 0, prepaid = 0;
    for (const r of filtered) {
      units += r.qty; revenue += r.amount; tax += r.tax;
      if (r.payment === "COD") cod++; else if (r.payment === "PREPAID") prepaid++;
    }
    return { units, revenue, tax, cod, prepaid, unknown: filtered.length - cod - prepaid };
  }, [filtered]);

  const dateWise = useMemo(() => {
    const map = new Map<string, { orders: number; units: number; revenue: number }>();
    for (const r of filtered) {
      const key = r.dispatch_date || "No folder date";
      const e = map.get(key) ?? { orders: 0, units: 0, revenue: 0 };
      e.orders++; e.units += r.qty; e.revenue += r.amount;
      map.set(key, e);
    }
    return [...map.entries()].sort((a, b) => b[0].localeCompare(a[0]));
  }, [filtered]);

  /** The marketplaces actually present, so the legend never invents one. */
  const platforms = useMemo(
    () => [...new Set(filtered.map((r) => r.platform || "Other"))].sort(),
    [filtered]);

  const add = (into: Totals, r: ReportRow) => { into.orders++; into.units += r.qty; into.amount += r.amount; };

  const trend = useMemo<DayColumn[]>(() => {
    const map = new Map<string, DayColumn>();
    for (const r of filtered) {
      if (!r.dispatch_date) continue;
      let col = map.get(r.dispatch_date);
      if (!col) {
        const full = prettyDay(r.dispatch_date);
        col = { day: r.dispatch_date, label: full.replace(/\s\d{4}$/, ""), full, byPlatform: {}, total: emptyTotals() };
        map.set(r.dispatch_date, col);
      }
      const key = r.platform || "Other";
      col.byPlatform[key] = col.byPlatform[key] ?? emptyTotals();
      add(col.byPlatform[key], r);
      add(col.total, r);
    }
    return [...map.values()].sort((a, b) => a.day.localeCompare(b.day));
  }, [filtered]);

  /** Firms for the chosen day, or for the whole range when no day is picked. */
  const firmRows = useMemo<FirmRow[]>(() => {
    const map = new Map<string, FirmRow>();
    for (const r of filtered) {
      if (pickedDay && r.dispatch_date !== pickedDay) continue;
      const firm = r.firm || "Unassigned";
      let row = map.get(firm);
      if (!row) { row = { firm, byPlatform: {}, total: emptyTotals() }; map.set(firm, row); }
      const key = r.platform || "Other";
      row.byPlatform[key] = row.byPlatform[key] ?? emptyTotals();
      add(row.byPlatform[key], r);
      add(row.total, r);
    }
    return [...map.values()].sort((a, b) => b.total.orders - a.total.orders);
  }, [filtered, pickedDay]);

  const firmTotal = useMemo(
    () => firmRows.reduce((t, f) => ({ orders: t.orders + f.total.orders, units: t.units + f.total.units, amount: t.amount + f.total.amount }), emptyTotals()),
    [firmRows]);

  /**
   * Evergreen sells on Flipkart and over the counter, and nowhere else, so its
   * total is those two added together. The shop figure is the B2C sales
   * entries, which never come from a marketplace label.
   */
  /** Ranked by Master SKU, so a product listed under several codes counts once. */
  const topSkus = useMemo<RankRow[]>(() => {
    const map = new Map<string, Totals>();
    for (const r of filtered) {
      if (pickedDay && r.dispatch_date !== pickedDay) continue;
      const name = r.master || r.sku || "Unmapped";
      const t = map.get(name) ?? emptyTotals();
      t.orders++; t.units += r.qty; t.amount += r.amount;
      map.set(name, t);
    }
    return [...map.entries()].map(([name, total]) => ({ name, total }));
  }, [filtered, pickedDay]);

  /** Where the parcels landed. Walk-in sales have no state, so they are "Shop". */
  const topStates = useMemo<RankRow[]>(() => {
    const map = new Map<string, Totals>();
    for (const r of filtered) {
      if (pickedDay && r.dispatch_date !== pickedDay) continue;
      const name = r.state || "Not on label";
      const t = map.get(name) ?? emptyTotals();
      t.orders++; t.units += r.qty; t.amount += r.amount;
      map.set(name, t);
    }
    if (!pickedDay && shopSales.length) {
      const shop = emptyTotals();
      for (const sale of shopSales) { shop.orders++; shop.units += sale.qty; shop.amount += Number(sale.amount || 0); }
      map.set("Shop", shop);
    }
    return [...map.entries()].map(([name, total]) => ({ name, total }));
  }, [filtered, pickedDay, shopSales]);

  const evergreen = useMemo(() => {
    const online = filtered
      .filter((r) => /evergreen/i.test(r.firm) && r.platform === "Flipkart")
      .reduce((sum, r) => sum + r.amount, 0);
    const shop = shopSales.reduce((sum, s) => sum + Number(s.amount || 0), 0);
    return { online, shop, total: online + shop };
  }, [filtered, shopSales]);

  type PackRow = { qty: number; orders: number; category: string; raws: Set<string> };

  const packingAll = useMemo(() => {
    const map = new Map<string, PackRow>();
    for (const r of filtered) {
      const key = r.master || r.sku || "Unmapped";
      const e = map.get(key) ?? { qty: 0, orders: 0, category: r.category || "Uncategorized", raws: new Set<string>() };
      e.qty += r.qty; e.orders++; if (r.sku) e.raws.add(r.sku);
      map.set(key, e);
    }
    return [...map.entries()];
  }, [filtered]);

  /**
   * Category pills: how many Master SKUs the category holds, and how many
   * orders actually brought one.
   *
   * Orders are counted by order number, not by line, because one order can
   * carry several SKUs of the same category and is still one order. An order
   * holding two categories counts under both, which is what "orders from this
   * category" means.
   */
  const packCategories = useMemo(() => {
    const skus = new Map<string, number>();
    for (const [, v] of packingAll) skus.set(v.category, (skus.get(v.category) ?? 0) + 1);

    const orders = new Map<string, Set<string>>();
    for (const r of filtered) {
      const name = r.category || "Uncategorized";
      const set = orders.get(name) ?? new Set<string>();
      set.add(r.order_number);
      orders.set(name, set);
    }

    return [...skus.entries()]
      .map(([name, n]) => [name, n, orders.get(name)?.size ?? 0] as const)
      .sort((a, b) =>
        a[0] === "Uncategorized" ? 1 : b[0] === "Uncategorized" ? -1 : a[0].localeCompare(b[0]));
  }, [packingAll, filtered]);

  /** Every distinct order in range, however many categories it spans. */
  const packOrderCount = useMemo(
    () => new Set(filtered.map((r) => r.order_number)).size, [filtered]);

  /** The same count for whatever category is selected, so the line agrees with the pill. */
  const packShownOrders = useMemo(() => {
    if (!packCategory) return packOrderCount;
    return new Set(filtered.filter((r) => (r.category || "Uncategorized") === packCategory)
      .map((r) => r.order_number)).size;
  }, [filtered, packCategory, packOrderCount]);

  const packSorter = useMemo(() => ({
    "units-desc": (a: [string, PackRow], b: [string, PackRow]) => b[1].qty - a[1].qty,
    "units-asc": (a: [string, PackRow], b: [string, PackRow]) => a[1].qty - b[1].qty,
    "orders-desc": (a: [string, PackRow], b: [string, PackRow]) => b[1].orders - a[1].orders,
    "orders-asc": (a: [string, PackRow], b: [string, PackRow]) => a[1].orders - b[1].orders,
  }[packSort]), [packSort]);

  const packing = useMemo(() => {
    const rows = packCategory ? packingAll.filter(([, v]) => v.category === packCategory) : packingAll;
    return [...rows].sort(packSorter);
  }, [packingAll, packCategory, packSorter]);

  /**
   * The same list, split by marketplace.
   *
   * A packer works one marketplace at a time: the bag, the label and the
   * courier all differ, so a single combined list has to be mentally
   * separated before anything can be picked. Split here instead.
   *
   * Flipkart and Meesho lead because those are the two that are packed; any
   * other marketplace follows, and one with nothing in range is not shown.
   */
  const packByPlatform = useMemo(() => {
    const order = (name: string) =>
      name === "Flipkart" ? 0 : name === "Meesho" ? 1 : name === "Amazon" ? 2 : 3;

    const map = new Map<string, Map<string, PackRow>>();
    const orders = new Map<string, Set<string>>();

    for (const r of filtered) {
      const category = r.category || "Uncategorized";
      if (packCategory && category !== packCategory) continue;
      const name = r.platform || "Other";

      const seen = orders.get(name) ?? new Set<string>();
      seen.add(r.order_number);
      orders.set(name, seen);

      const key = r.master || r.sku || "Unmapped";
      const rows = map.get(name) ?? new Map<string, PackRow>();
      const e = rows.get(key) ?? { qty: 0, orders: 0, category, raws: new Set<string>() };
      e.qty += r.qty; e.orders++; if (r.sku) e.raws.add(r.sku);
      rows.set(key, e);
      map.set(name, rows);
    }

    return [...map.entries()]
      .map(([name, rows]) => ({
        name,
        rows: [...rows.entries()].sort(packSorter),
        orders: orders.get(name)?.size ?? 0,
        units: [...rows.values()].reduce((n, v) => n + v.qty, 0),
      }))
      .sort((a, b) => order(a.name) - order(b.name) || a.name.localeCompare(b.name));
  }, [filtered, packCategory, packSorter]);

  const filterSummary = (): (string | number)[][] => [
    ["Range", `${prettyDay(props.from)} to ${prettyDay(props.to)}`],
    ["Drive folder", folder.length ? folder.join(" / ") : props.driveRoot],
    ["Payment", payment || "Any"],
    ["Risk", risk || "Any"],
    ["Search", query || "-"],
  ];

  const exportTable = (): ExportTable => {
    if (tab === "datewise") {
      return { title: "Date-wise dispatch", name: "date-wise-dispatch", summary: filterSummary(),
        columns: ["Dispatch date", "Orders", "Units", "Revenue"],
        rows: dateWise.map(([d, v]) => [d, v.orders, v.units, Number(v.revenue.toFixed(2))]) };
    }
    if (tab === "packing") {
      return { title: "Master SKU packing list", name: "master-sku-packing-list", summary: filterSummary(),
        columns: ["Marketplace", "Master SKU", "Category", "Units", "Orders", "Listed SKUs"],
        rows: packByPlatform.flatMap((p) =>
          p.rows.map(([m, v]) => [p.name, m, v.category, v.qty, v.orders, [...v.raws].join(" | ")])) };
    }
    if (tab === "exceptions") {
      return { title: "Exceptions and cancellations", name: "exceptions-cancelled", summary: filterSummary(),
        columns: ["Dispatch date", "Order no.", "Platform", "Firm", "Customer", "SKU", "Qty", "Amount"],
        rows: cancelled.map((r) => [r.dispatch_date, r.order_number, r.platform, r.firm, r.customer, r.sku, r.qty, r.amount]) };
    }
    if (tab === "returns") {
      return { title: "Returns received", name: "returns", summary: filterSummary(),
        columns: ["Received", "Order no.", "AWB", "Type", "Condition", "Platform", "Firm", "SKU", "Customer", "Amount"],
        rows: returns.map((r) => [r.received, r.order_number, r.awb, r.type, r.condition, r.platform, r.firm, r.sku, r.customer, r.amount]) };
    }
    if (tab === "shop") {
      return { title: "Shop sales", name: "shop-sales", summary: filterSummary(),
        columns: ["Date", "SKU", "Category", "Qty", "Amount", "Customer", "Note"],
        rows: shopSales.map((s) => [s.sale_date, s.sku, s.category, s.qty, Number(s.amount), s.customer_name ?? "", s.note ?? ""]) };
    }
    return {
      title: "Order details", name: "order-details",
      summary: [...filterSummary(), ["Orders", filtered.length], ["Units", totals.units], ["Revenue", Number(totals.revenue.toFixed(2))], ["Tax", Number(totals.tax.toFixed(2))]],
      columns: ["Dispatch date", "Order date", "Platform", "Firm", "Order no.", "Customer", "Address", "City", "State", "Pincode", "SKU", "Master SKU", "Size", "Colour", "HSN", "Qty", "Taxable", "Tax", "Total", "Payment", "Courier", "AWB", "Parcels on this order", "Risk", "Seller GSTIN", "Source file", "Page"],
      rows: filtered.map((r) => [r.dispatch_date, r.order_date, r.platform, r.firm, r.order_number, r.customer, r.address, r.city, r.state, r.pincode, r.sku, r.master, r.size, r.color, r.hsn, r.qty, r.taxable, r.tax, r.amount, r.payment, r.courier, r.awb, r.parcels, r.risk, r.gstin, r.source, r.page]),
    };
  };

  const CAP = 500;
  const shown = filtered.slice(0, CAP);

  return (
    <>
      <PageHeader
        title="Order Details & Reporting"
        subtitle={<>Drive folder <span className="sku">{props.driveRoot}</span>{props.lastSync ? <> &middot; last synced {props.lastSync}</> : null}</>}
        actions={<><SyncDriveButton label="Sync from Drive now" /><ExportButtons build={exportTable} withCsv disabled={!filtered.length && tab === "orders"} /></>}
      />

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <DateRangePicker range={props.rangeKey} from={props.from} to={props.to} />
        {risk ? (
          // Arriving from a Dashboard tile pre-filters the list. With the risk
          // dropdown gone this is the only way back to the full list, so it has
          // to be visible and clearable.
          <button
            onClick={() => setRisk("")}
            title="Show every risk level"
            className="inline-flex items-center gap-1.5 rounded-md border border-ink-200 bg-white px-2.5 py-1 text-[12px] font-medium text-ink-700 hover:bg-ink-100"
          >
            {risk === "DUPLICATE" ? "Duplicate dispatch"
              : risk === "RED" ? "High risk"
              : risk === "YELLOW" ? "Review"
              : risk === "GREEN" ? "Normal" : risk}
            <X className="h-3.5 w-3.5" strokeWidth={2} />
          </button>
        ) : null}
        <div className="relative min-w-56 flex-1">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-400" />
          <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search order, customer, SKU, AWB, pincode"
            className="h-8 pl-8 text-[13px]" />
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-[230px_1fr]">
        <Card className="h-fit">
          <CardBody className="p-2">
            <div className="flex items-center justify-between gap-2 px-1.5 pb-1.5">
              <span className="text-[10px] font-semibold uppercase tracking-[0.1em] text-ink-500">Folders</span>
              <button
                className="text-[11px] font-medium text-brand-700 hover:underline"
                onClick={() => setClosed(closed.size ? new Set() : new Set(branchPaths(tree)))}
              >{closed.size ? "Expand all" : "Collapse all"}</button>
            </div>
            <div className="scrollbar-thin max-h-[560px] overflow-y-auto">
              <TreeBranch node={tree} path={[]} selected={folder} onSelect={setFolder} depth={0} closed={closed} toggle={toggleBranch} />
            </div>
          </CardBody>
        </Card>

        <div>
          <div className="mb-3 grid grid-cols-2 gap-3 lg:grid-cols-5">
            <StatCard label="Orders" value={count(filtered.length)} />
            <StatCard label="Units" value={count(totals.units)} />
            <StatCard label="Revenue" value={rupees(totals.revenue)} />
            <StatCard label="Tax" value={rupees(totals.tax)} />
            <StatCard label="COD / Prepaid" value={<span>{count(totals.cod)} <span className="text-ink-300">/</span> {count(totals.prepaid)}</span>}
              caption={totals.unknown ? `${count(totals.unknown)} not readable` : undefined} />
          </div>

          <p className="mb-3 text-[13px] text-ink-600">
            Gross dispatch: <strong className="tabular text-ink-900">{count(filtered.length)}</strong>
            {"  ·  "}Returns received: <strong className="tabular text-ink-900">{count(returns.length)}</strong>
            {"  ·  "}Cancelled: <strong className="tabular text-ink-900">{count(cancelled.length)}</strong>
            {"  ·  "}B2C sales entries: <strong className="tabular text-ink-900">{count(shopSales.length)}</strong>
          </p>

          <Card className="mb-3">
            <CardBody className="grid gap-3 sm:grid-cols-3">
              <div>
                <div className="text-[13px] text-ink-500">Evergreen total</div>
                <div className="tabular mt-0.5 text-[17px] font-semibold text-ink-900">{rupees(evergreen.total)}</div>
              </div>
              <div>
                <div className="text-[13px] text-ink-500">Online (Flipkart)</div>
                <div className="tabular mt-0.5 text-[17px] font-semibold text-ink-900">{rupees(evergreen.online)}</div>
              </div>
              <div>
                <div className="text-[13px] text-ink-500">Shop / walk-in</div>
                <div className="tabular mt-0.5 text-[17px] font-semibold text-ink-900">{rupees(evergreen.shop)}</div>
              </div>
            </CardBody>
          </Card>

          <UnderlineTabs
            className="mb-3"
            value={tab}
            onChange={setTab}
            tabs={[
              { value: "orders", label: "Order details" },
              { value: "datewise", label: "Date-wise dispatch" },
              { value: "packing", label: "Master SKU packing list" },
              { value: "exceptions", label: `Exceptions / cancelled (${count(cancelled.length)})` },
              { value: "returns", label: `Returns (${count(returns.length)})` },
              { value: "shop", label: `Shop sales (${count(shopSales.length)})` },
            ]}
          />

          {tab === "orders" && (
            <>
              <p className="mb-2 text-xs text-ink-500">
                {folder.length ? folder.join(" / ") : "All folders"} &middot; {count(filtered.length)} rows
                {filtered.length > CAP ? ` (showing the first ${count(CAP)} — exports include every row)` : ""}
              </p>
              <TableWrap>
                <Table>
                  <thead><tr>
                    <Th>Dispatch date</Th><Th>Order date</Th><Th>Platform</Th><Th>Firm</Th><Th>Order no.</Th>
                    <Th>Customer</Th><Th>City / State</Th><Th>Pincode</Th><Th>SKU</Th><Th>Size / Colour</Th>
                    <Th className="text-right">Qty</Th><Th className="text-right">Taxable</Th><Th>Payment</Th><Th>Risk</Th>
                  </tr></thead>
                  <tbody>
                    {shown.map((r) => (
                      <Tr key={`${r.id}:${r.awb}`}>
                        <Td className="whitespace-nowrap">{prettyDay(r.dispatch_date)}</Td>
                        <Td className="whitespace-nowrap text-ink-600">{r.order_date ? prettyDay(r.order_date) : "—"}</Td>
                        <Td>{r.platform}</Td>
                        <Td>{r.firm || "—"}</Td>
                        <Td><span className="sku">{r.order_number}</span></Td>
                        <Td>{r.customer || "—"}</Td>
                        <Td className="text-ink-600">{[r.city, r.state].filter(Boolean).join(", ") || "—"}</Td>
                        <Td className="tabular">{r.pincode || "—"}</Td>
                        <Td><span className="sku">{r.sku || "—"}</span></Td>
                        <Td className="text-ink-600">{[r.size, r.color].filter(Boolean).join(" / ") || "—"}</Td>
                        <Td className="tabular text-right">{r.qty}</Td>
                        <Td className="tabular text-right">{inr(r.taxable)}</Td>
                        <Td>{r.payment === "COD" ? <Badge tone="warn">COD</Badge> : r.payment === "PREPAID" ? <Badge tone="ok">Prepaid</Badge> : <Badge>{r.payment || "?"}</Badge>}</Td>
                        <Td className="whitespace-nowrap">
                          <RiskBadge level={r.risk} />
                          {r.parcels > 1 ? (
                            <Badge tone="warn" className="ml-1.5" title={`This order number went out on ${r.parcels} different tracking numbers`}>
                              {r.parcels}× dispatch
                            </Badge>
                          ) : null}
                        </Td>
                      </Tr>
                    ))}
                    {!shown.length ? <Empty colSpan={14}>No orders match these filters.</Empty> : null}
                  </tbody>
                </Table>
              </TableWrap>
            </>
          )}

          {tab === "datewise" && (
            <>
              <Card className="mb-4">
                <CardHeader>
                  <CardTitle>Daily dispatch trend</CardTitle>
                  <MetricToggle value={trendMetric} onChange={setTrendMetric} />
                </CardHeader>
                <CardBody className="space-y-3">
                  <Legend platforms={platforms} />
                  <DailyTrend days={trend} platforms={platforms} metric={trendMetric}
                    selected={pickedDay} onSelect={setPickedDay} />
                  <p className="text-xs text-ink-500">
                    Click a day to see that day&rsquo;s firm and marketplace split below. Click it again to go back to the whole range.
                  </p>
                </CardBody>
              </Card>

              <Card className="mb-4">
                <CardHeader>
                  <CardTitle>Daily dispatch summary</CardTitle>
                  <MetricToggle value={summaryMetric} onChange={setSummaryMetric} />
                </CardHeader>
                <CardBody className="space-y-4">
                  <div className="flex flex-wrap items-center gap-3">
                    <Select
                      value={pickedDay ?? ""}
                      onChange={(e) => setPickedDay(e.target.value || null)}
                      className="h-9 w-56 text-[13px]"
                    >
                      <option value="">All selected dates</option>
                      {trend.map((d) => <option key={d.day} value={d.day}>{d.label}</option>)}
                    </Select>
                    <span className="text-[13px] text-ink-600">
                      Total orders <strong className="tabular text-ink-900">{count(firmTotal.orders)}</strong>
                      {"  ·  "}Total units <strong className="tabular text-ink-900">{count(firmTotal.units)}</strong>
                      {"  ·  "}Total amount <strong className="tabular text-ink-900">{rupees(firmTotal.amount)}</strong>
                    </span>
                  </div>
                  <Legend platforms={platforms} />
                  <FirmBars firms={firmRows} platforms={platforms} metric={summaryMetric} />
                </CardBody>
              </Card>

              <div className="mb-4 grid gap-4 lg:grid-cols-2">
                <Card>
                  <CardHeader className="flex-wrap">
                    <div>
                      <CardTitle>Top SKU</CardTitle>
                      <p className="mt-0.5 text-[13px] text-ink-500">Highest selling in the selected dispatch dates</p>
                    </div>
                    <MetricToggle value={skuMetric} onChange={setSkuMetric} />
                  </CardHeader>
                  <CardBody>
                    <RankedBars rows={topSkus} metric={skuMetric} colour={PLATFORM_COLOUR.Flipkart ?? "#1d7ac4"}
                      empty="No dispatches in this range." />
                  </CardBody>
                </Card>

                <Card>
                  <CardHeader className="flex-wrap">
                    <div>
                      <CardTitle>Top state</CardTitle>
                      <p className="mt-0.5 text-[13px] text-ink-500">Where the dispatched parcels landed</p>
                    </div>
                    <MetricToggle value={stateMetric} onChange={setStateMetric} />
                  </CardHeader>
                  <CardBody>
                    <RankedBars rows={topStates} metric={stateMetric} colour={PLATFORM_COLOUR.Meesho ?? "#c0398a"}
                      empty="No dispatches in this range." />
                  </CardBody>
                </Card>
              </div>

            {/*
              A month of dispatch dates is thirty rows, and the page grew by
              that much every time a longer range was picked. The table keeps
              its own height and scrolls inside it instead.
            */}
            <TableWrap className="max-h-[22rem] overflow-y-auto">
              <Table>
                <thead className="sticky top-0 z-10 bg-white"><tr><Th>Dispatch date</Th><Th className="text-right">Orders</Th><Th className="text-right">Units</Th><Th className="text-right">Revenue</Th></tr></thead>
                <tbody>
                  {dateWise.map(([day, v]) => (
                    <Tr key={day}>
                      <Td className="whitespace-nowrap">{day === "No folder date" ? day : prettyDay(day)}</Td>
                      <Td className="tabular text-right">{count(v.orders)}</Td>
                      <Td className="tabular text-right">{count(v.units)}</Td>
                      <Td className="tabular text-right">{rupees(v.revenue)}</Td>
                    </Tr>
                  ))}
                  {!dateWise.length ? <Empty colSpan={4} /> : null}
                </tbody>
              </Table>
            </TableWrap>
            </>
          )}

          {tab === "packing" && (
            <>
              <div className="mb-3 flex flex-wrap items-center gap-1.5">
                <Pill active={!packCategory} onClick={() => setPackCategory("")}>
                  All Categories <span className="opacity-60">&mdash; {count(packOrderCount)} orders</span>
                </Pill>
                {packCategories.map(([name, n, orders]) => (
                  <Pill key={name} active={packCategory === name} onClick={() => setPackCategory(name)}
                    title={`${count(n)} Master SKUs · ${count(orders)} orders carried one`}>
                    {name} <span className="opacity-60">({count(n)}) &mdash; {count(orders)} orders</span>
                  </Pill>
                ))}
              </div>

              <div className="mb-3 flex flex-wrap items-center gap-1.5">
                <span className="mr-1 text-[13px] text-ink-500">Sort</span>
                {([
                  ["orders-desc", "Orders: High \u2192 Low"],
                  ["orders-asc", "Orders: Low \u2192 High"],
                  ["units-desc", "Units: High \u2192 Low"],
                  ["units-asc", "Units: Low \u2192 High"],
                ] as const).map(([value, label]) => (
                  <Pill key={value} active={packSort === value} onClick={() => setPackSort(value)}>{label}</Pill>
                ))}
              </div>

              {/* The list is sent for one day, so the button appears only when
                  the report is showing one day. A range has no single day to
                  send, and guessing one would send the wrong list. */}
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <span className="text-[13px] text-ink-500">
                  {props.from === props.to
                    ? "Sends each packer their own categories on Telegram."
                    : "Pick a single day to send this list on Telegram."}
                </span>
                {props.from === props.to ? <SendPackingButton day={props.from} /> : null}
              </div>

              <p className="mb-3 text-[13px] text-ink-600">
                {folder.length ? folder.join(" / ") : "All folders"}
                {"  ·  "}Dispatch dates {props.from} to {props.to}
                {/* Counted by order number: the per-SKU figures beside each row
                    are lines, and adding those would count an order once per
                    SKU it carried. */}
                {"  ·  "}<strong className="tabular text-ink-900">{count(packShownOrders)}</strong> orders
                {"  ·  "}<strong className="tabular text-ink-900">{count(packing.reduce((n, [, v]) => n + v.qty, 0))}</strong> units
              </p>

            <div className="space-y-4">
              {packByPlatform.map((p) => (
                <Card key={p.name}>
                  <CardHeader>
                    <CardTitle>{p.name}</CardTitle>
                    <span className="text-[13px] text-ink-600">
                      <strong className="tabular text-ink-900">{count(p.orders)}</strong> orders
                      {"  ·  "}
                      <strong className="tabular text-ink-900">{count(p.units)}</strong> units
                      {"  ·  "}
                      <strong className="tabular text-ink-900">{count(p.rows.length)}</strong> Master SKUs
                    </span>
                  </CardHeader>
                  <TableWrap className="border-0 shadow-none">
                    <Table>
                      <thead><tr><Th>Master SKU</Th><Th>Category</Th><Th className="text-right">Units</Th><Th className="text-right">Orders</Th><Th>Listed SKUs</Th></tr></thead>
                      <tbody>
                        {p.rows.map(([master, v]) => (
                          <Tr key={master}>
                            <Td><span className="sku font-medium">{master}</span></Td>
                            <Td className="text-ink-600">{v.category}</Td>
                            <Td className="tabular text-right font-medium">{count(v.qty)}</Td>
                            <Td className="tabular text-right text-ink-600">{count(v.orders)}</Td>
                            <Td className="sku text-[11px] text-ink-500">{[...v.raws].join("  ·  ")}</Td>
                          </Tr>
                        ))}
                        {!p.rows.length ? <Empty colSpan={5} /> : null}
                      </tbody>
                    </Table>
                  </TableWrap>
                </Card>
              ))}
              {!packByPlatform.length ? (
                <Card><CardBody><p className="text-[13px] text-ink-500">Nothing dispatched in this range.</p></CardBody></Card>
              ) : null}
            </div>
            </>
          )}

          {tab === "exceptions" && (
            <>
              <AddCancelForm />
            <TableWrap>
              <Table>
                <thead><tr><Th>Dispatch date</Th><Th>Order no.</Th><Th>Platform</Th><Th>Firm</Th><Th>Customer</Th><Th>SKU</Th><Th className="text-right">Qty</Th><Th className="text-right">Amount</Th><Th /></tr></thead>
                <tbody>
                  {cancelled.slice(0, CAP).map((r) => (
                    <Tr key={r.id}>
                      <Td className="whitespace-nowrap">{r.dispatch_date ? prettyDay(r.dispatch_date) : "—"}</Td>
                      <Td><span className="sku">{r.order_number}</span></Td>
                      <Td>{r.platform}</Td><Td>{r.firm || "—"}</Td><Td>{r.customer || "—"}</Td>
                      <Td><span className="sku">{r.sku || "—"}</span></Td>
                      <Td className="tabular text-right">{r.qty}</Td>
                      <Td className="tabular text-right">{inr(r.amount)}</Td>
                      <Td className="text-right">
                        <UndoButton onClick={() => restoreForOrder("order_exclusions", r.id)} label="Undo cancel" />
                      </Td>
                    </Tr>
                  ))}
                  {!cancelled.length ? <Empty colSpan={9}>No cancellations in this range.</Empty> : null}
                </tbody>
              </Table>
            </TableWrap>
            </>
          )}

          {tab === "returns" && (
            <>
              <AddReturnForm />
            <div className="mb-3 flex flex-wrap items-center gap-2">
              <div className="relative min-w-56 flex-1">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-400" />
                <Input value={returnQuery} onChange={(e) => setReturnQuery(e.target.value)}
                  placeholder="Search order number, AWB, SKU, customer, firm"
                  className="h-8 pl-8 text-[13px]" />
              </div>
              <span className="tabular text-[12px] text-ink-500">
                {returnQuery.trim()
                  ? `${count(shownReturns.length)} of ${count(returns.length)}`
                  : `${count(returns.length)} returns`}
              </span>
              {returnQuery.trim() ? (
                <button type="button" onClick={() => setReturnQuery("")}
                  className="rounded-input border border-ink-200 px-2 py-1 text-[12px] text-ink-600 hover:border-ink-300">
                  Clear
                </button>
              ) : null}
            </div>
            <TableWrap>
              <Table>
                <thead><tr><Th>Received</Th><Th>Order no.</Th><Th>AWB</Th><Th>Type</Th><Th>Condition</Th><Th>Platform</Th><Th>Firm</Th><Th>SKU</Th><Th className="text-right">Amount</Th><Th /></tr></thead>
                <tbody>
                  {shownReturns.slice(0, CAP).map((r) => (
                    <Tr key={r.id}>
                      <Td className="whitespace-nowrap">{prettyDay(r.received)}</Td>
                      <Td><span className="sku">{r.order_number || "—"}</span></Td>
                      <Td className="sku text-[11px]">{r.awb || "—"}</Td>
                      <Td><Badge tone={r.type === "RTO" ? "warn" : "neutral"}>{r.type === "RTO" ? "RTO" : "Customer"}</Badge></Td>
                      <Td className="text-ink-600">{r.condition || "—"}</Td>
                      <Td>{r.platform || "—"}</Td><Td>{r.firm || "—"}</Td>
                      <Td><span className="sku">{r.sku || "—"}</span></Td>
                      <Td className="tabular text-right">{inr(r.amount)}</Td>
                      <Td className="text-right">
                        <UndoButton onClick={() => restoreForOrder("order_returns", r.orderId)} label="Undo return" />
                      </Td>
                    </Tr>
                  ))}
                  {!shownReturns.length ? (
                    <Empty colSpan={10}>
                      {returnQuery.trim()
                        ? "No return here matches that."
                        : "No returns received in this range."}
                    </Empty>
                  ) : null}
                </tbody>
              </Table>
            </TableWrap>
            </>
          )}

          {tab === "shop" && (
            <>
              <AddShopSaleForm skus={props.skuOptions} />
            <TableWrap>
              <Table>
                <thead><tr><Th>Date</Th><Th>SKU</Th><Th>Category</Th><Th className="text-right">Qty</Th><Th className="text-right">Amount</Th><Th>Customer</Th><Th>Note</Th><Th /></tr></thead>
                <tbody>
                  {shopSales.map((s) => (
                    <Tr key={s.id}>
                      <Td className="whitespace-nowrap">{prettyDay(s.sale_date)}</Td>
                      <Td><span className="sku">{s.sku}</span></Td>
                      <Td>{s.category}</Td>
                      <Td className="tabular text-right">{s.qty}</Td>
                      <Td className="tabular text-right">{inr(Number(s.amount))}</Td>
                      <Td>{s.customer_name || "—"}</Td>
                      <Td className="text-ink-600">{s.note || "—"}</Td>
                      <Td className="text-right">
                        <UndoButton
                          label="Remove this sale"
                          text="Remove"
                          confirm={`Remove the ${s.sku} sale of ${inr(Number(s.amount))}?`}
                          onClick={() => deleteShopSale(s.id)}
                        />
                      </Td>
                    </Tr>
                  ))}
                  {!shopSales.length ? <Empty colSpan={8}>No shop sales in this range.</Empty> : null}
                </tbody>
              </Table>
            </TableWrap>
            </>
          )}
        </div>
      </div>
    </>
  );
}
