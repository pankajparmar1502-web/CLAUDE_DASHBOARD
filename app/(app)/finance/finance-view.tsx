"use client";
import { Fragment, useEffect, useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Check, ChevronRight, Clock3, Minus, Pencil, Plus, Search, Trash2, TrendingDown, TrendingUp, X } from "lucide-react";
import { PageHeader } from "@/components/page-header";
import { DateRangePicker } from "@/components/date-range";
import { ExportButtons } from "@/components/export-buttons";
import { SyncSettlementButton } from "@/components/sync-settlement-button";
import { Card, CardBody, CardHeader, CardTitle, StatCard } from "@/components/ui/card";
import { UnderlineTabs } from "@/components/ui/tabs";
import { OverviewTab } from "./overview-view";
import type { Overview } from "@/lib/finance-overview";
import { useProductGroups, ProductName, PerSize } from "@/components/ui/product-group";
import { suggestSizePrices } from "@/lib/product-groups";
import { SkuPicker } from "@/components/ui/sku-picker";
import { Button } from "@/components/ui/button";
import { Input, Select, Label } from "@/components/ui/input";
import { TableWrap, Table, Th, Td, Tr, Empty } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { cn, count, inr, rupees } from "@/lib/utils";
import { FIXED_COST } from "@/lib/pricing";
import { istToday, prettyDay, type RangeKey } from "@/lib/ist";
import { ALL_FIRMS } from "@/lib/firms";
import { TransfersCard } from "./transfers-card";
import { PurchaseDialog, type PurchaseSku } from "./purchase-dialog";
import type { Transfer } from "@/lib/transfers";
import { applyCategoryMargin, decideExpense, deleteExpense, saveExpense, savePricing } from "./actions";
import { BarList, DivergingBars, StackBar, FIN, type BarItem } from "./finance-charts";
import { useSaveNote } from "@/components/ui/save-note";
import { OrderLookup } from "./order-lookup";
import { isPersonal, subCategoriesFor } from "@/lib/expenses";

/** The settlement components a card can open. */
export type PayoutPart =
  | "settlement" | "commission" | "fixed_fee" | "collection_fee" | "shipping"
  | "return_charges" | "ads" | "recovery" | "fines" | "compensation";

export const PART_LABEL: Record<PayoutPart, string> = {
  settlement: "Net settlement",
  commission: "Fixed fee",
  fixed_fee: "Fixed fee",
  collection_fee: "Collection fee",
  shipping: "Shipping & collection fee",
  return_charges: "Return shipping",
  ads: "Advertisement",
  recovery: "Affiliate / influencer fee",
  fines: "Platform fines",
  compensation: "Compensation",
};

export type PayoutGroup = {
  platform: string; firm: string; lines: number; orders: number;
  settlement: number; commission: number; fixed_fee: number; collection_fee: number;
  shipping: number; return_charges: number; ads: number;
  tax: number; recovery: number; fines: number; compensation: number; other: number;
};

export type ExpenseRow = {
  id: string; expense_date: string; firm: string; category: string; amount: number;
  payment_mode: string; paid_to: string; bill_number: string; remark: string;
  sub_category: string | null;
  /** Rows written before approval existed have none of these. */
  status?: string | null; entered_by?: string | null; source?: string | null;
};
/** Only what the per-account line-count chart needs; the file listing itself was dropped. */
export type SettlementFileRow = { platform: string; firm: string; line_count: number };
export type PricingRow = {
  sku: string; category: string; shopOnly: boolean; saved: boolean;
  /** The product this size belongs to, or null when the SKU stands alone. */
  product: string | null;
  purchase: number | null; hsn: string; gstPercent: number | null; transport: number | null;
  adPercent: number | null; marginPercent: number | null; mappingMargin: number;
  packagingMeesho: number | null; packagingFlipkart: number | null;
  /** Across the counter: no returns, no ads, no bag, no marketplace cut. */
  shopPrice: number | null; shopMargin: number;
  meeshoPrice: number | null; flipkartPrice: number | null; mappingPrice: number | null;
  returnBurden: number | null;
};
/** Average received per delivered unit, for one firm or one marketplace. */
/** One order's share of a payout card; advertising and fines fall back to the day paid. */
/** One firm-and-platform's share of a card, counted over every order in range. */
export type PayoutSummaryRow = {
  firm: string; platform: string;
  plus: number; plusRows: number; minus: number; minusRows: number;
  /** Why money left, and why it came in. */
  reasons: { reason: string; total: number; rows: number }[];
  credits: { reason: string; total: number; rows: number }[];
};

export type PartDetailRow = {
  order: string; sku: string; units: number; reason: string; reasonKey: string; day: string;
  firm: string; platform: string; account: string; value: number; lines: number;
};

export type DeliveredRow = {
  name: string; units: number; total: number; avg: number;
  /** Orders counted by reference, since one order can be paid over several lines. */
  orders: number; perOrder: number;
};

export type SkuSettlementRow = {
  master: string; sku: string; platform: string; mapping: boolean;
  units: number; target: number;
  /** What the marketplace actually paid out for these units, and per unit. */
  received: number; receivedPerUnit: number;
  perUnit: number; total: number; ok: boolean;
  /** All-in cost of one unit, and what one unit actually earned over it. */
  cost: number | null; code: number | null;
};

/**
 * Who paid, offered in the order the money usually moves: the shop first,
 * because most expenses are still booked there.
 */
const EXPENSE_FIRMS = [
  "Evergreen Agro And Gardening Mall",
  ...ALL_FIRMS.filter((f) => f !== "Evergreen Agro And Gardening Mall"),
];
const NO_NAME = "Not named";
const CATEGORIES = ["One Time Capital Cost", "Fuel", "Packaging Material", "Staff Salary & Expenses", "Purchase", "Repayment", "Courier / Freight Charges", "Maintenance & Repairs", "Personal"];
const MODES = ["NEFT", "Credit Card", "GPay", "Cash", "UPI / GPay / PhonePe", "Net Banking (NEFT/RTGS/IMPS)", "Debit/Credit Card", "Cheque", "Other"];
type Tab = "overview" | "expenses" | "settlements" | "skusettlement" | "pricing";

/** Deductions arrive negative from the marketplace, so red follows the sign. */
/** A compact plus/minus toggle: the total, what it covers, and whether it is on. */
function SignChip({ tone, label, value, note, on, onClick }: {
  tone: "ok" | "danger"; label: string; value: number; note: string;
  on: boolean; onClick: () => void;
}) {
  const Icon = tone === "ok" ? TrendingUp : TrendingDown;
  const text = tone === "ok" ? "text-ok" : "text-danger";
  return (
    <button
      type="button" onClick={onClick} aria-pressed={on}
      className={[
        "flex items-center gap-2 rounded-input border px-3 py-1.5 text-left transition-colors",
        on ? (tone === "ok" ? "border-brand-400 bg-brand-50" : "border-danger bg-danger-bg")
           : "border-ink-200 bg-white hover:border-ink-300",
      ].join(" ")}
    >
      <Icon className={`h-4 w-4 shrink-0 ${text}`} strokeWidth={1.75} />
      <span className="text-[12px] text-ink-500">{label}</span>
      <span className={`tabular text-[14px] font-semibold ${text}`}>{rupees(value)}</span>
      <span className="text-[11px] text-ink-400">{note}</span>
    </button>
  );
}

/**
 * What one unit earned over everything it cost. Blank where the SKU has no
 * saved purchase price, because a guess here would read as a fact.
 */
function CodeCell({ value, cost }: { value: number | null; cost?: number | null }) {
  if (value === null) {
    return <Td className="tabular text-right text-ink-300" title="No purchase price saved for this SKU yet">&mdash;</Td>;
  }
  return (
    <Td
      className={value >= 0 ? "tabular text-right font-medium text-ok" : "tabular text-right font-medium text-danger"}
      title={cost == null ? undefined : `Cost per unit ${rupees(cost)}`}
    >
      {value >= 0 ? "+" : ""}{inr(value)}
    </Td>
  );
}

/** Money in reads green, money out reads red, and nothing reads as nothing. */
function Money({ v }: { v: number }) {
  if (!v) return <span className="text-ink-400">—</span>;
  return <span className={v < 0 ? "text-danger" : "text-ok"}>{rupees(v)}</span>;
}

/**
 * Average per delivered unit, with the units and the total it came from
 * underneath. An average on its own hides how much is behind it, and a firm
 * with fifteen units should not read like one with five hundred.
 */
function AvgCard({ row, label, selected, onClick }: {
  row: DeliveredRow; label?: string; selected?: boolean; onClick?: () => void;
}) {
  const body = (
    <>
      <div className="truncate text-[12px] leading-tight text-ink-500" title={label ?? row.name}>{label ?? row.name}</div>
      <div className="tabular mt-1 text-[19px] font-semibold leading-none text-ink-900">
        {row.units ? rupees(row.avg) : <span className="text-ink-400">—</span>}
      </div>
      <div className="tabular mt-1.5 text-[11px] text-ink-500">
        {row.orders ? `${rupees(row.perOrder)} per order` : "\u2014"}
      </div>
      <div className="tabular mt-0.5 text-[11px] text-ink-400">
        {count(row.orders)} orders &middot; {count(row.units)} units &middot; {rupees(row.total)}
      </div>
    </>
  );

  const shell = [
    "w-full rounded-card border px-3.5 py-3 text-left transition-[background-color,border-color,box-shadow] duration-150",
    selected ? "border-brand-500 bg-brand-50 shadow-lift ring-1 ring-brand-500/20" : "border-ink-200 bg-white shadow-card",
    onClick ? "cursor-pointer hover:border-brand-300 hover:shadow-lift" : "",
  ].join(" ");

  if (!onClick) return <div className={shell}>{body}</div>;
  return <button type="button" onClick={onClick} aria-pressed={!!selected} className={shell}>{body}</button>;
}

function MoneyCard({ label, value, caption, strong, selected, onClick }: {
  label: string; value: number; caption?: string; strong?: boolean; selected?: boolean; onClick?: () => void;
}) {
  const body = (
    <>
      <div className="text-[12px] leading-tight text-ink-500">{label}</div>
      <div className={`tabular mt-1 text-[17px] font-semibold ${
        value < 0 ? "text-danger" : value > 0 ? "text-ok" : "text-ink-400"}`}>
        {rupees(value)}
      </div>
      {caption ? <div className="tabular mt-1 text-[11px] leading-tight text-ink-500">{caption}</div> : null}
    </>
  );

  const shell = [
    "w-full rounded-card border px-3 py-2.5 text-left transition-[background-color,border-color,box-shadow] duration-150",
    selected ? "border-brand-500 bg-brand-50 shadow-lift ring-1 ring-brand-500/20"
      : strong ? "border-ink-300 bg-ink-100/60" : "border-ink-200 bg-white",
    onClick ? "cursor-pointer hover:border-brand-300 hover:shadow-lift" : "",
  ].join(" ");

  if (!onClick) return <div className={shell}>{body}</div>;
  return (
    <button type="button" onClick={onClick} aria-pressed={!!selected} className={shell}>
      {body}
    </button>
  );
}


const productOfPricing = (p: PricingRow) => p.product;
const skuOfPricing = (p: PricingRow) => p.sku;

/** One SKU's price levers — one size, whether alone or under a product. */
function PricingTr({ p, onEdit, indent = false }: {
  p: PricingRow; onEdit: (p: PricingRow) => void; indent?: boolean;
}) {
  return (
    <Tr className={indent ? "bg-ink-50/50" : ""}>
      <Td className={indent ? "pl-9" : undefined}>
        <span className="sku font-medium">{p.sku}</span>
        {p.shopOnly ? <Badge className="ml-2">Shop only</Badge> : null}
      </Td>
      <Td className="text-ink-600">{p.category}</Td>
      <Td className="tabular text-right">{p.purchase == null ? "—" : inr(p.purchase)}</Td>
      <Td className="sku text-[12px]">{p.hsn || "—"}</Td>
      <Td className="tabular text-right">{p.gstPercent == null ? "—" : p.gstPercent}</Td>
      <Td className="tabular text-right">{p.transport == null ? "—" : inr(p.transport)}</Td>
      <Td className="tabular text-right text-ink-600">{p.packagingMeesho == null ? "—" : inr(p.packagingMeesho)}</Td>
      <Td className="tabular text-right text-ink-600">{p.adPercent ?? "—"}</Td>
      <Td className="tabular text-right text-ink-600">{p.marginPercent ?? "—"}</Td>
      <Td className="tabular text-right font-medium"
        title={`${p.shopMargin}% shop margin for ${p.category}`}>
        {p.shopPrice == null ? "—" : rupees(p.shopPrice)}
      </Td>
      <Td className="tabular text-right font-medium">{p.meeshoPrice == null ? <Badge tone="warn">Not set</Badge> : rupees(p.meeshoPrice)}</Td>
      <Td className="tabular text-right font-medium">{p.flipkartPrice == null ? "—" : rupees(p.flipkartPrice)}</Td>
      <Td className="tabular text-right text-ink-600">{p.mappingPrice == null ? "—" : rupees(p.mappingPrice)}</Td>
      <Td className="text-right">
        <Button size="sm" onClick={() => onEdit(p)}>
          <Pencil className="h-4 w-4" strokeWidth={1.75} /> Adjust
        </Button>
      </Td>
    </Tr>
  );
}

export function FinanceView(props: {
  rangeKey: RangeKey; from: string; to: string; initialTab: string;
  expenses: ExpenseRow[]; files: SettlementFileRow[]; payout: PayoutGroup[];
  pricing: PricingRow[]; skuSettlement: SkuSettlementRow[];
  payoutDetail: Record<string, PartDetailRow[]>;
  payoutSummary: Record<string, PayoutSummaryRow[]>;
  delivered: { firms: DeliveredRow[]; platforms: DeliveredRow[] };
  categories: string[]; margins: { category: string; margin: number; mapping: number }[];
  /** The last payment date held for each marketplace. */
  syncedTill?: { platform: string; date: string }[];
  /** Money moved between the firms, every row regardless of date. */
  transfers?: Transfer[];
  /** Master SKUs a purchase can name, and whether stock is counted for each. */
  purchaseSkus?: PurchaseSku[];
  /** Everything the overview draws, summed in the database. */
  overview?: Overview | null;
}) {
  const router = useRouter();
  const [, startTransition] = useTransition();
  const syncedTill = props.syncedTill ?? [];
  const [tab, setTab] = useState<Tab>((["overview", "expenses", "settlements", "skusettlement", "pricing"].includes(props.initialTab) ? props.initialTab : "overview") as Tab);
  const [note, setNote, flash] = useSaveNote();
  const [adding, setAdding] = useState(false);
  const [query, setQuery] = useState("");
  const [gapFilter, setGapFilter] = useState<"" | "plus" | "minus">("");
  const [openMasters, setOpenMasters] = useState<Set<string>>(new Set());
  const [pricingQuery, setPricingQuery] = useState("");
  // 261 SKUs is past the point of scrolling, and the product view hides the
  // sizes, so a size can only be found by searching for it.
  const pricingRows = useMemo(() => {
    const q = pricingQuery.trim().toLowerCase();
    if (!q) return props.pricing;
    return props.pricing.filter((p) => [p.sku, p.category, p.product, p.hsn]
      .some((v) => (v ?? "").toLowerCase().includes(q)));
  }, [props.pricing, pricingQuery]);
  const {
    groups: pricingGroups, grouped: pricingGrouped, setGrouped: setPricingGrouped,
    products: pricingProducts, isOpen: pricingOpen, toggle: togglePricing,
  } = useProductGroups(pricingRows, productOfPricing, skuOfPricing);
  const [stackSku, setStackSku] = useState("");
  const [payPlatform, setPayPlatform] = useState("");
  const [payFirm, setPayFirm] = useState("");
  const [payPart, setPayPart] = useState<PayoutPart | null>(null);
  const [editPricing, setEditPricing] = useState<PricingRow | null>(null);
  const [settlePlatform, setSettlePlatform] = useState("");

  const refresh = () => startTransition(() => router.refresh());
  const after = (r: { ok: boolean; message: string }) => { setNote({ ok: r.ok, text: r.message }); if (r.ok) { refresh(); setAdding(false); } };

  // Every expense in the chosen date range. The category picker and the search
  // box are gone, and the search box they shared belongs to the SKU settlement
  // tab, so filtering here would hide rows with nothing on screen to explain it.
  // A pending expense is a claim, not a cost: it stays out of every total
  // until the owner has said yes. Rows from before approval existed carry no
  // status, and those were all entered by the owner on this screen.
  const [expenseSlice, setExpenseSlice] = useState<"all" | "business" | "purchase" | "personal">("all");
  const [personalWho, setPersonalWho] = useState<string | null>(null);
  const [askingPurchase, setAskingPurchase] = useState<ExpenseRow | null>(null);
  const pendingExpenses = props.expenses.filter((e) => e.status === "Pending");
  const expenses = props.expenses.filter((e) => (e.status ?? "Approved") === "Approved");

  const expenseTotal = expenses.reduce((a, e) => a + Number(e.amount), 0);

  // Two things sit inside the expense table that are not the cost of running
  // the shop, and each swamps what is left when it is mixed in.
  //
  // Purchase is money turned into goods, not spent. Personal is a partner's
  // own money going out through the business account — it has to be recorded,
  // and it has to be kept out of what the business is said to cost.
  const sumOf = (keep: (e: ExpenseRow) => boolean) =>
    expenses.filter(keep).reduce((a, e) => a + Number(e.amount), 0);

  // Which slice the table below is showing. The tiles are the filter: the
  // number someone just read is the thing they want to look inside.
  const slice = expenseSlice;
  const inSlice = (e: ExpenseRow) =>
    slice === "purchase" ? e.category === "Purchase"
    : slice === "personal" ? isPersonal(e.category)
        && (!personalWho || (e.sub_category ?? NO_NAME) === personalWho)
    : slice === "business" ? e.category !== "Purchase" && !isPersonal(e.category)
    : true;
  const shownExpenses = expenses.filter(inSlice);

  // Whose personal money it was. Older rows carry no name at all, and they
  // are worth seeing rather than quietly dropping — that pile is the one that
  // most needs sorting out.
  const personalByWho = useMemo(() => {
    const m = new Map<string, { total: number; count: number }>();
    for (const e of expenses) {
      if (!isPersonal(e.category)) continue;
      const who = e.sub_category ?? NO_NAME;
      const seen = m.get(who) ?? { total: 0, count: 0 };
      m.set(who, { total: seen.total + Number(e.amount), count: seen.count + 1 });
    }
    return [...m.entries()].sort((a, b) => b[1].total - a[1].total);
  }, [expenses]);

  const purchaseTotal = sumOf((e) => e.category === "Purchase");
  const personalTotal = sumOf((e) => isPersonal(e.category));
  const runningEntries = expenses.filter((e) => e.category !== "Purchase" && !isPersonal(e.category));
  const runningTotal = expenseTotal - purchaseTotal - personalTotal;
  const byCategory = useMemo(() => {
    const m = new Map<string, number>();
    // Personal is split by whom it was for; everything else stands as itself.
    for (const e of expenses) {
      const name = e.sub_category ? `${e.category} · ${e.sub_category}` : e.category;
      m.set(name, (m.get(name) ?? 0) + Number(e.amount));
    }
    return [...m.entries()].sort((a, b) => b[1] - a[1]);
  }, [expenses]);

  const gaps = useMemo(() => {
    const rows = props.skuSettlement.filter((r) =>
      (!gapFilter || (gapFilter === "plus" ? r.total > 0 : r.total < 0)) &&
      (!settlePlatform || r.platform === settlePlatform));
    const q = query.trim().toLowerCase();
    return q ? rows.filter((r) => r.sku.toLowerCase().includes(q) || r.master.toLowerCase().includes(q)) : rows;
  }, [props.skuSettlement, gapFilter, query, settlePlatform]);

  /**
   * One row per Master SKU, with its listed SKUs folded underneath.
   *
   * A Master SKU is usually sold under several listed SKUs — the same 8" pot
   * is "8 inch 6 qt" on one listing and "(T) 8 NR BLK-6pcs" on another — and
   * seeing the same master repeated once per listing hides what it is really
   * settling at. Target and per-unit figures are weighted by units, because a
   * listing that sold 1,296 units should not count the same as one that sold 7.
   */
  const gapGroups = useMemo(() => {
    const byMaster = new Map<string, SkuSettlementRow[]>();
    for (const r of gaps) byMaster.set(r.master, [...(byMaster.get(r.master) ?? []), r]);
    const groups = [...byMaster.entries()].map(([master, children]) => {
      const units = children.reduce((a, r) => a + r.units, 0);
      const received = children.reduce((a, r) => a + r.received, 0);
      const total = children.reduce((a, r) => a + r.total, 0);
      const targetTotal = children.reduce((a, r) => a + r.target * r.units, 0);
      return {
        master, children: [...children].sort((a, b) => b.units - a.units),
        platforms: [...new Set(children.map((r) => r.platform))].sort(),
        // A master is not on one rule or the other — each of its listings is.
        // Counting them keeps the master row honest about the mix instead of
        // claiming the whole master settles at a margin only one listing uses.
        ownUnits: children.filter((r) => !r.mapping).reduce((a, r) => a + r.units, 0),
        mappingUnits: children.filter((r) => r.mapping).reduce((a, r) => a + r.units, 0),
        ownCount: children.filter((r) => !r.mapping).length,
        mappingCount: children.filter((r) => r.mapping).length,
        units, received, total,
        // A master is only as priceable as its children: if one listing has no
        // saved cost, the master's figure would quietly understate it, so it
        // goes blank rather than wrong.
        code: children.some((r) => r.code === null) ? null
          : children.reduce((a, r) => a + (r.code ?? 0) * r.units, 0) / (units || 1),
        target: units ? targetTotal / units : 0,
        receivedPerUnit: units ? received / units : 0,
        perUnit: units ? total / units : 0,
      };
    });
    return gapFilter === "minus"
      ? groups.sort((a, b) => a.total - b.total)
      : groups.sort((a, b) => b.total - a.total);
  }, [gaps, gapFilter]);

  const plusTotal = props.skuSettlement.filter((r) => r.total > 0).reduce((a, r) => a + r.total, 0);
  const minusTotal = props.skuSettlement.filter((r) => r.total < 0).reduce((a, r) => a + r.total, 0);

  /** The single SKU carrying most of each side, which is where to look first. */
  const topPlus = props.skuSettlement.reduce<SkuSettlementRow | null>(
    (best, r) => (r.total > 0 && (!best || r.total > best.total) ? r : best), null);
  const topMinus = props.skuSettlement.reduce<SkuSettlementRow | null>(
    (worst, r) => (r.total < 0 && (!worst || r.total < worst.total) ? r : worst), null);

  /** Every firm added together, for the "All" card at the head of each row. */
  /** What the open card is made of, biggest first, as the server worked it out. */
  const [partQuery, setPartQuery] = useState("");
  const [partSign, setPartSign] = useState<"" | "plus" | "minus">("");
  const [partReason, setPartReason] = useState("");
  // A term left over from the last card would silently cut down the next one.
  useEffect(() => { setPartQuery(""); setPartSign(""); setPartReason(""); }, [payPart]);
  // The pickers above the cards must reach the panel too, or a card showing one
  // firm's money opens on to every firm's orders. The tail row ("Everything
  // else") carries no firm, so it only survives when nothing is being filtered.
  const allPartRows = useMemo(() => {
    const rows = payPart ? (props.payoutDetail[payPart] ?? []) : [];
    if (!payPlatform && !payFirm) return rows;
    return rows.filter((r) =>
      (!payPlatform || r.platform === payPlatform) && (!payFirm || r.firm === payFirm));
  }, [props.payoutDetail, payPart, payPlatform, payFirm]);
  /**
   * The chips read the whole card, the table lists the largest few thousand.
   * Adding up only what the table holds made the chips disagree with the card
   * above them whenever the range ran past a couple of thousand orders.
   */
  const partSummary = useMemo(() => {
    const rows = (payPart ? (props.payoutSummary[payPart] ?? []) : []).filter((b) =>
      (!payPlatform || b.platform === payPlatform) && (!payFirm || b.firm === payFirm));
    const reasons = new Map<string, { total: number; rows: number }>();
    const credits = new Map<string, { total: number; rows: number }>();
    let plus = 0, plusRows = 0, minus = 0, minusRows = 0;
    for (const b of rows) {
      plus += b.plus; plusRows += b.plusRows; minus += b.minus; minusRows += b.minusRows;
      for (const [list, into] of [[b.reasons, reasons], [b.credits ?? [], credits]] as const) {
        for (const r of list) {
          const e = into.get(r.reason) ?? { total: 0, rows: 0 };
          e.total += r.total; e.rows += r.rows;
          into.set(r.reason, e);
        }
      }
    }
    return {
      plus, plusRows, minus, minusRows,
      reasons: [...reasons.entries()].sort((a, b) => a[1].total - b[1].total),
      credits: [...credits.entries()].sort((a, b) => b[1].total - a[1].total),
    };
  }, [props.payoutSummary, payPart, payPlatform, payFirm]);

  // The share is read against the whole card, not against whatever the search
  // or the plus/minus filter left.
  const partTotal = partSummary.plus + partSummary.minus;
  const partPlus = partSummary.plus;
  const partMinus = partSummary.minus;
  /**
   * The chips follow whichever direction is open: money out explains itself
   * by what took it, money in by what paid it.
   */
  const partReasons = partSign === "plus" ? partSummary.credits : partSummary.reasons;

  const partRows = useMemo(() => {
    const q = partQuery.trim().toLowerCase();
    return allPartRows.filter((r) => {
      // The tail row is a net of many orders, in and out together, so it
      // belongs to no sign and no reason.
      if ((partSign || partReason) && !r.account) return false;
      if (partSign === "plus" && r.value <= 0) return false;
      if (partSign === "minus" && r.value >= 0) return false;
      if (partReason && r.reasonKey !== partReason) return false;
      if (!q) return true;
      return r.order.toLowerCase().includes(q) || r.sku.toLowerCase().includes(q)
        || r.account.toLowerCase().includes(q) || r.day.includes(q)
        || r.reason.toLowerCase().includes(q);
    });
  }, [allPartRows, partQuery, partSign, partReason]);

  // The category drives which names the sub-category picker offers.
  const [newCategory, setNewCategory] = useState(CATEGORIES[0]);

  const [showAvgBreakdown, setShowAvgBreakdown] = useState(false);
  // A platform filter is driven from those cards, so hiding them would leave the
  // table filtered with nothing on screen to say why.
  const breakdownOpen = showAvgBreakdown || settlePlatform !== "";

  const allDelivered = useMemo(() => {
    const units = props.delivered.firms.reduce((a, f) => a + f.units, 0);
    const total = props.delivered.firms.reduce((a, f) => a + f.total, 0);
    // An order belongs to one firm, so the firm counts add up without double counting.
    const orders = props.delivered.firms.reduce((a, f) => a + f.orders, 0);
    return { name: "All", units, total, avg: units ? total / units : 0,
      orders, perOrder: orders ? total / orders : 0 };
  }, [props.delivered.firms]);

  /** Spend per day, so a one-off outlay stands out from the steady ones. */
  const expenseByDay = useMemo<BarItem[]>(() => {
    const m = new Map<string, number>();
    for (const e of expenses) m.set(e.expense_date, (m.get(e.expense_date) ?? 0) + Number(e.amount));
    return [...m.entries()].sort((a, b) => b[0].localeCompare(a[0])).slice(0, 10)
      .map(([day, value]) => ({ name: prettyDay(day), value }));
  }, [expenses]);

  /** The worst gaps first, both ways, so the SKUs losing money are at the top. */
  const gapByMaster = useMemo<BarItem[]>(() => {
    const m = new Map<string, { value: number; units: number }>();
    for (const r of props.skuSettlement) {
      const e = m.get(r.master) ?? { value: 0, units: 0 };
      e.value += r.total; e.units += r.units;
      m.set(r.master, e);
    }
    return [...m.entries()].map(([name, v]) => ({ name, value: v.value, note: `${count(v.units)} units` }));
  }, [props.skuSettlement]);

  /** The priced SKUs, which are the only ones whose cost stack can be drawn. */
  const pricedSkus = useMemo(() => props.pricing.filter((p) => p.saved && p.meeshoPrice), [props.pricing]);

  /**
   * Where one selling price goes. Ads and margin are what is left after the
   * costs, exactly as the pricing formula works it out, rather than a second
   * calculation that could drift from it.
   */
  const stack = useMemo(() => {
    const row = pricedSkus.find((p) => p.sku === stackSku) ?? pricedSkus[0];
    if (!row || !row.meeshoPrice) return null;
    const purchase = row.purchase ?? 0;
    const gst = (purchase * (row.gstPercent ?? 0)) / 100;
    const costs = [
      { name: "Purchase", value: purchase },
      { name: "GST", value: gst },
      { name: "Fixed cost", value: FIXED_COST },
      { name: "Transport", value: row.transport ?? 0 },
      { name: "Packaging", value: row.packagingMeesho ?? 0 },
      { name: "Return burden", value: row.returnBurden ?? 0 },
    ];
    const spent = costs.reduce((a, c) => a + c.value, 0);
    return {
      row,
      total: row.meeshoPrice,
      segments: [...costs, { name: "Ads + margin", value: Math.max(0, row.meeshoPrice - spent) }],
    };
  }, [pricedSkus, stackSku]);

  /** The payout rows the platform and firm pickers leave in view. */
  const payoutRows = useMemo(() => props.payout.filter((p) =>
    (!payPlatform || p.platform === payPlatform) && (!payFirm || p.firm === payFirm)),
  [props.payout, payPlatform, payFirm]);

  const payoutTotal = useMemo(() => payoutRows.reduce((t, p) => ({
    lines: t.lines + p.lines, orders: t.orders + p.orders,
    settlement: t.settlement + p.settlement, commission: t.commission + p.commission,
    fixed_fee: t.fixed_fee + p.fixed_fee, collection_fee: t.collection_fee + p.collection_fee,
    shipping: t.shipping + p.shipping,
    return_charges: t.return_charges + p.return_charges, ads: t.ads + p.ads,
    tax: t.tax + p.tax, recovery: t.recovery + p.recovery, fines: t.fines + p.fines,
    compensation: t.compensation + p.compensation, other: t.other + p.other,
  }), { lines: 0, orders: 0, settlement: 0, commission: 0, fixed_fee: 0, collection_fee: 0, shipping: 0, return_charges: 0, ads: 0, tax: 0, recovery: 0, fines: 0, compensation: 0, other: 0 }),
  [payoutRows]);

  /**
   * What the card above says this part comes to, worked out from a different
   * grouping of the same lines. The panel adds up orders; the card adds up
   * firms. If the two ever drift apart the screen says so rather than letting
   * one of them quietly be wrong.
   */
  const cardValue = !payPart ? 0
    : payPart === "commission" ? payoutTotal.commission + payoutTotal.fixed_fee
    : payoutTotal[payPart as keyof typeof payoutTotal] as number;


  /**
   * The platform split under a card's total, biggest first: "Flipkart -1,200 - Meesho -150".
   * Only platforms that actually carry some of this amount appear, and nothing is
   * shown when a single platform carries all of it - the card already says that.
   */
  const splitCaption = (read: (p: PayoutGroup) => number) => {
    const m = new Map<string, number>();
    for (const p of payoutRows) {
      const v = read(p);
      if (!v) continue;
      m.set(p.platform || "Unknown", (m.get(p.platform || "Unknown") ?? 0) + v);
    }
    const parts = [...m.entries()].filter(([, v]) => v !== 0)
      .sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]));
    if (!parts.length) return undefined;
    // With several platforms in view, one of them carrying the whole amount is
    // worth saying out loud: Flipkart reports no shipping fee at all, so that
    // card is Meesho's alone and looked like a gap until it said so.
    const inView = new Set(payoutRows.map((p) => p.platform || "Unknown"));
    if (parts.length === 1) {
      return inView.size > 1 && parts[0] ? `${parts[0][0]} only` : undefined;
    }
    return parts.map(([name, v]) => `${name} ${rupees(v)}`).join("  \u2014  ");
  };

  const settlementTotals = useMemo(() => {
    const m = new Map<string, { files: number; lines: number }>();
    for (const f of props.files) {
      const key = `${f.platform} · ${f.firm}`;
      const e = m.get(key) ?? { files: 0, lines: 0 };
      e.files++; e.lines += Number(f.line_count ?? 0);
      m.set(key, e);
    }
    return [...m.entries()].sort((a, b) => b[1].lines - a[1].lines);
  }, [props.files]);

  const exportTable = () => {
    if (tab === "settlements") {
      return { title: "Marketplace settlement", name: "marketplace-settlement",
        columns: ["Firm", "Platform", "Orders", "Return shipping", "Commission", "Shipping fee", "Ads", "Recovery", "Net amount"],
        rows: payoutRows.map((p) => [p.firm, p.platform, p.orders, p.return_charges, p.commission, p.shipping, p.ads, p.recovery, p.settlement]) };
    }
    if (tab === "skusettlement") {
      return { title: "SKU wise settlement", name: "sku-wise-settlement",
        columns: ["Master SKU", "Listed SKU", "Platform", "Listing", "Units", "Target price", "Received / unit", "Received", "Per unit", "Code", "Total"],
        rows: gaps.map((r) => [r.master, r.sku, r.platform, r.mapping ? "Mapping" : "Own", r.units, r.target,
          r.receivedPerUnit, r.received, r.perUnit, r.code ?? "", r.total]) };
    }
    if (tab === "pricing") {
      return { title: "SKU pricing breakdown", name: "sku-pricing-breakdown",
        columns: ["SKU", "Category", "Purchase", "HSN", "GST %", "Transport", "Ads %", "Margin %", "Packaging (Meesho)", "Packaging (Flipkart)", "Shop price", "Meesho price", "Flipkart price", "Flipkart mapping price"],
        rows: props.pricing.map((p) => [p.sku, p.category, p.purchase ?? "", p.hsn, p.gstPercent ?? "", p.transport ?? "", p.adPercent ?? "", p.marginPercent ?? "", p.packagingMeesho ?? "", p.packagingFlipkart ?? "", p.shopPrice ?? "", p.meeshoPrice ?? "", p.flipkartPrice ?? "", p.mappingPrice ?? ""]) };
    }
    return { title: "Expenses", name: "expenses",
      summary: [
        ["Range", `${prettyDay(props.from)} to ${prettyDay(props.to)}`],
        ["Business expenses", Number(runningTotal.toFixed(2))],
        ["Purchase", Number(purchaseTotal.toFixed(2))],
        ["Personal", Number(personalTotal.toFixed(2))],
        ["Everything together", Number(expenseTotal.toFixed(2))],
        ["Entries", expenses.length],
      ],
      columns: ["Date", "Firm", "Category", "Who it was for", "Description", "Paid to", "Bill no.", "Payment mode", "Amount"],
      // What is on screen is what gets exported: the tiles are a filter, and
      // a download that quietly ignored it would be the wrong list.
      rows: shownExpenses.map((e) => [e.expense_date, e.firm, e.category, e.remark, e.paid_to, e.bill_number, e.payment_mode, Number(e.amount)]) };
  };

  return (
    <>
      <PageHeader
        title="Finance"
        subtitle={<>{prettyDay(props.from)} to {prettyDay(props.to)} &middot; INR</>}
        actions={
          <>
            {/* The settlement figures are read off the payment files, so the
                button that re-reads them belongs where they are looked at. */}
            {tab === "settlements" ? <SyncSettlementButton label="Sync payment files" /> : null}
            <ExportButtons build={exportTable} />
          </>
        }
      />

      <div className="mb-4"><DateRangePicker range={props.rangeKey} from={props.from} to={props.to} /></div>

      {flash}
      {note ? (
        <div className={note.ok ? "mb-3 rounded-card bg-ok-bg px-3 py-2 text-[13px] text-ok" : "mb-3 rounded-card bg-danger-bg px-3 py-2 text-[13px] text-danger"}>{note.text}</div>
      ) : null}

      <UnderlineTabs className="mb-4" value={tab} onChange={setTab} tabs={[
        { value: "overview", label: "Overview" },
        { value: "expenses", label: "Manual expenses" },
        { value: "settlements", label: "Marketplace settlements" },
        { value: "skusettlement", label: "SKU wise settlement" },
        { value: "pricing", label: "SKU pricing breakdown" },
      ]} />

      {askingPurchase ? (
        <PurchaseDialog
          expense={{
            id: askingPurchase.id, amount: Number(askingPurchase.amount),
            paid_to: askingPurchase.paid_to, entered_by: askingPurchase.entered_by ?? null,
          }}
          skus={props.purchaseSkus ?? []}
          onClose={() => setAskingPurchase(null)}
          onDone={(message, ok) => after({ ok, message })}
        />
      ) : null}

      {tab === "overview" && (props.overview
        ? <OverviewTab data={props.overview} />
        : <Card><CardBody><p className="py-10 text-center text-sm text-ink-500">
            No settlement data for this range yet.
          </p></CardBody></Card>)}

      {tab === "expenses" && (
        <>
          <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
            <StatCard label="Business expenses" value={rupees(runningTotal)}
              caption={`${count(runningEntries.length)} entries · what the shop costs to run`}
              selected={slice === "business"}
              onClick={() => setExpenseSlice(slice === "business" ? "all" : "business")} />
            <StatCard label="Purchase" value={rupees(purchaseTotal)}
              caption={`${count(expenses.filter((e) => e.category === "Purchase").length)} entries · stock bought`}
              selected={slice === "purchase"}
              onClick={() => setExpenseSlice(slice === "purchase" ? "all" : "purchase")} />
            <StatCard label="Personal" value={rupees(personalTotal)}
              caption={`${count(expenses.filter((e) => isPersonal(e.category)).length)} entries · personal and repayment`}
              selected={slice === "personal"}
              onClick={() => {
                setPersonalWho(null);
                setExpenseSlice(slice === "personal" ? "all" : "personal");
              }} />
            <StatCard label="Everything together" value={rupees(expenseTotal)}
              caption={`${count(expenses.length)} entries`}
              selected={slice === "all"}
              onClick={() => setExpenseSlice("all")} />
            <StatCard label="Daily average" value={rupees(runningEntries.length
              ? runningTotal / Math.max(1, new Set(runningEntries.map((e) => e.expense_date)).size) : 0)}
              caption="business expenses only"
              selected={slice === "business"}
              onClick={() => setExpenseSlice(slice === "business" ? "all" : "business")} />
          </div>

          {slice === "personal" && personalByWho.length ? (
            <div className="mb-4 rounded-card border border-ink-200 bg-ink-50 p-2.5">
              <div className="mb-2 text-[11px] font-semibold uppercase tracking-[0.07em] text-ink-500">
                Whose personal spend
              </div>
              <div className="flex flex-wrap gap-2">
                {personalByWho.map(([who, v]) => {
                  const on = personalWho === who;
                  return (
                    <button
                      key={who}
                      type="button"
                      onClick={() => setPersonalWho(on ? null : who)}
                      className={on
                        ? "rounded-card border border-brand-600 bg-brand-600 px-3 py-1.5 text-left text-white"
                        : "rounded-card border border-ink-200 bg-white px-3 py-1.5 text-left hover:border-ink-300"}
                    >
                      <span className="block text-[12px] opacity-80">{who}</span>
                      <span className="tabular block text-[14px] font-semibold">{rupees(v.total)}</span>
                      <span className="block text-[11px] opacity-70">{count(v.count)} entries</span>
                    </button>
                  );
                })}
              </div>
            </div>
          ) : null}

          {/* Claims from the phones, waiting to be allowed. Above the form
              because deciding on what is already spent comes before adding
              more. */}
          {pendingExpenses.length ? (
            <Card className="mb-4 border-warn">
              <CardHeader>
                <div className="min-w-0">
                  <CardTitle>
                    <Clock3 className="mr-1.5 inline h-4 w-4 text-warn" strokeWidth={1.75} /> Waiting for approval
                  </CardTitle>
                  <p className="mt-1 text-[12px] text-ink-500">
                    {pendingExpenses.length} recorded on Telegram · {rupees(pendingExpenses.reduce((a, e) => a + Number(e.amount), 0))} · not counted in any total yet
                  </p>
                </div>
              </CardHeader>
              <CardBody className="p-0">
                <TableWrap>
                  <Table>
                    <thead><tr><Th>Date</Th><Th>Entered by</Th><Th>Paid by</Th><Th>Category</Th><Th>Paid to</Th><Th>Mode</Th><Th className="text-right">Amount</Th><Th /></tr></thead>
                    <tbody>
                      {pendingExpenses.map((e) => (
                        <Tr key={e.id}>
                          <Td className="whitespace-nowrap">{prettyDay(e.expense_date)}</Td>
                          <Td><Badge tone="brand">{e.entered_by ?? "—"}</Badge></Td>
                          <Td className="text-ink-600">{e.firm}</Td>
                          <Td className="text-ink-600">
                            {e.category}{e.sub_category ? ` · ${e.sub_category}` : ""}
                          </Td>
                          <Td className="text-ink-600">{e.paid_to || "—"}</Td>
                          <Td className="text-ink-600">{e.payment_mode}</Td>
                          <Td className="tabular text-right font-medium">{rupees(Number(e.amount))}</Td>
                          <Td className="whitespace-nowrap text-right">
                            <Button size="sm" variant="primary"
                              title={e.category === "Purchase"
                                ? "Approve — asks what was bought"
                                : "Approve — count it"}
                              onClick={() => {
                                // A purchase cannot be approved blind: stock and
                                // cost both hang off answers only the buyer has.
                                if (e.category === "Purchase") setAskingPurchase(e);
                                else startTransition(async () => after(await decideExpense(e.id, true)));
                              }}>
                              <Check className="h-4 w-4" strokeWidth={2} />
                            </Button>
                            <Button size="sm" variant="ghost" title="Turn it down"
                              onClick={() => {
                                if (!window.confirm(`Turn down ${rupees(Number(e.amount))} from ${e.entered_by ?? "this entry"}?`)) return;
                                startTransition(async () => after(await decideExpense(e.id, false)));
                              }}>
                              <X className="h-4 w-4 text-danger" strokeWidth={2} />
                            </Button>
                          </Td>
                        </Tr>
                      ))}
                    </tbody>
                  </Table>
                </TableWrap>
              </CardBody>
            </Card>
          ) : null}

          <TransfersCard transfers={props.transfers ?? []} />

          <div className="mb-3 flex flex-wrap items-center gap-2">
            <Button variant="primary" size="sm" onClick={() => setAdding(!adding)}>
              <Plus className="h-4 w-4" strokeWidth={2} /> Add expense
            </Button>
          </div>

          {adding && (
            <Card className="mb-3">
              <CardHeader><CardTitle>New expense</CardTitle></CardHeader>
              <CardBody>
                <form action={async (fd) => after(await saveExpense(fd))} className="grid gap-3 sm:grid-cols-3 lg:grid-cols-4">
                  <div><Label>Date</Label><Input type="date" name="expense_date" defaultValue={props.to} required /></div>
                  <div>
                    <Label>Paid by</Label>
                    <Select name="firm" required defaultValue={EXPENSE_FIRMS[0]}>
                      {EXPENSE_FIRMS.map((f) => <option key={f} value={f}>{f}</option>)}
                    </Select>
                  </div>
                  <div>
                    <Label>Category</Label>
                    <Select name="category" required value={newCategory}
                      onChange={(e) => setNewCategory(e.target.value)}>
                      {CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
                    </Select>
                  </div>
                  {/* Only the categories that have names to choose from show this. */}
                  {subCategoriesFor(newCategory).length > 0 && (
                    <div>
                      <Label>Who it was for</Label>
                      <Select name="sub_category" required defaultValue="">
                        <option value="" disabled>Choose…</option>
                        {subCategoriesFor(newCategory).map((x) => <option key={x} value={x}>{x}</option>)}
                      </Select>
                    </div>
                  )}
                  <div><Label>Payment mode</Label><Select name="payment_mode" required>{MODES.map((m) => <option key={m} value={m}>{m}</option>)}</Select></div>
                  <div><Label>Amount</Label><Input type="number" name="amount" step="0.01" min="0.01" required /></div>
                  <div><Label>Paid to</Label><Input name="paid_to" /></div>
                  <div><Label>Description</Label><Input name="remark" /></div>
                  <div className="flex items-end gap-2 sm:col-span-3 lg:col-span-4">
                    <Button type="submit" variant="primary">Save expense</Button>
                    <Button type="button" onClick={() => setAdding(false)}>Cancel</Button>
                  </div>
                </form>
              </CardBody>
            </Card>
          )}

          <div className="mb-4 grid gap-4 lg:grid-cols-2">
            <Card>
              <CardHeader><CardTitle>Where the money went</CardTitle></CardHeader>
              <CardBody>
                <BarList items={byCategory.map(([name, value]) => ({ name, value }))}
                  colour={FIN.spend} empty="No expenses in this range." />
              </CardBody>
            </Card>
            <Card>
              <CardHeader><CardTitle>Biggest days</CardTitle></CardHeader>
              <CardBody>
                <BarList items={expenseByDay} colour={FIN.neutral} limit={8} empty="No expenses in this range." />
              </CardBody>
            </Card>
          </div>

          {slice !== "all" ? (
            <div className="mb-2 flex flex-wrap items-center gap-2 text-[12.5px] text-ink-600">
              <span>
                Showing <strong className="text-ink-900">
                  {slice === "purchase" ? "Purchase"
                    : slice === "personal" ? `Personal${personalWho ? ` · ${personalWho}` : ""}`
                    : "Business expenses"}
                </strong> — {count(shownExpenses.length)} of {count(expenses.length)} entries
              </span>
              <Button size="sm" variant="ghost"
                onClick={() => { setPersonalWho(null); setExpenseSlice("all"); }}>
                <X className="h-4 w-4" strokeWidth={2} /> Show all
              </Button>
            </div>
          ) : null}

          <TableWrap>
            <Table>
              <thead><tr><Th>Date</Th><Th>Paid by</Th><Th>Category</Th><Th>Description</Th><Th>Paid to</Th><Th>Mode</Th><Th className="text-right">Amount</Th><Th /></tr></thead>
              <tbody>
                {shownExpenses.map((e) => (
                  <Tr key={e.id}>
                    <Td className="whitespace-nowrap">{prettyDay(e.expense_date)}</Td>
                    <Td><Badge tone="ok">{e.firm}</Badge></Td>
                    <Td className="text-ink-600">
                      {e.category}
                      {e.sub_category ? <span className="text-ink-400"> &middot; {e.sub_category}</span> : null}
                    </Td>
                    <Td>{e.remark || "—"}</Td>
                    <Td className="text-ink-600">{e.paid_to || "—"}</Td>
                    <Td className="text-ink-600">{e.payment_mode}</Td>
                    <Td className="tabular text-right font-medium">{rupees(Number(e.amount))}</Td>
                    <Td className="text-right">
                      <button className="text-ink-400 transition-colors hover:text-danger" title="Delete"
                        onClick={async () => { if (window.confirm("Delete this expense?")) after(await deleteExpense(e.id)); }}>
                        <Trash2 className="h-4 w-4" strokeWidth={1.75} />
                      </button>
                    </Td>
                  </Tr>
                ))}
                {!expenses.length ? <Empty colSpan={8}>No expenses in this range.</Empty> : null}
              </tbody>
            </Table>
          </TableWrap>
        </>
      )}

      {tab === "settlements" && (
        <>
          <div className="mb-4 flex flex-wrap items-end gap-3">
            <label className="block">
              <span className="mb-1 block text-xs font-medium text-ink-600">Platform</span>
              <Select value={payPlatform} onChange={(e) => setPayPlatform(e.target.value)} className="h-9 w-48 text-[13px]">
                <option value="">All platforms</option>
                {[...new Set(props.payout.map((p) => p.platform))].sort().map((p) => <option key={p} value={p}>{p}</option>)}
              </Select>
            </label>
            <label className="block">
              <span className="mb-1 block text-xs font-medium text-ink-600">Firm</span>
              <Select value={payFirm} onChange={(e) => setPayFirm(e.target.value)} className="h-9 w-full sm:w-64 text-[13px]">
                <option value="">All firms</option>
                {[...new Set(props.payout.map((p) => p.firm))].sort().map((f) => <option key={f} value={f}>{f}</option>)}
              </Select>
            </label>
          </div>

          <div className="mb-2 grid grid-cols-2 items-stretch gap-3 lg:grid-cols-4">
            <MoneyCard label="Net settlement" value={payoutTotal.settlement} strong
              caption={splitCaption((p) => p.settlement)}
              selected={payPart === "settlement"} onClick={() => setPayPart(payPart === "settlement" ? null : "settlement")} />
            {/* One card for what Flipkart charges on an order. The file splits it
                into commission and a fixed fee, but the commission is a rounding
                error beside the fixed fee - 46 rupees against 9,357 across a
                month - so both are shown together under the name that describes
                almost all of it. Summed rather than swapped, or the fixed fee
                would drop off the screen once the re-read has run. */}
            <MoneyCard label="Fixed fee" value={payoutTotal.commission + payoutTotal.fixed_fee}
              caption={splitCaption((p) => p.commission + p.fixed_fee)}
              selected={payPart === "commission"} onClick={() => setPayPart(payPart === "commission" ? null : "commission")} />
            {/* Flipkart has the column but has never charged one - nil across a
                whole month of 987 lines - and Meesho has no such fee at all. It
                is still read, so the money could never land nowhere, but the
                card only appears if there is something in it. */}
            {payoutTotal.collection_fee !== 0 && (
              <MoneyCard label="Collection fee" value={payoutTotal.collection_fee}
                caption={splitCaption((p) => p.collection_fee)}
                selected={payPart === "collection_fee"} onClick={() => setPayPart(payPart === "collection_fee" ? null : "collection_fee")} />
            )}
            <MoneyCard label="Shipping & collection fee" value={payoutTotal.shipping}
              caption={splitCaption((p) => p.shipping)}
              selected={payPart === "shipping"} onClick={() => setPayPart(payPart === "shipping" ? null : "shipping")} />
            <MoneyCard label="Return shipping" value={payoutTotal.return_charges}
              caption={splitCaption((p) => p.return_charges)}
              selected={payPart === "return_charges"} onClick={() => setPayPart(payPart === "return_charges" ? null : "return_charges")} />
            {/* Meesho's own Recovery Reason column names this on every row:
                "Affiliate Fee" - the cut taken when an affiliate or influencer
                link brought the sale. Checked across July, October, November
                and December files; the only other reason seen is a commission
                on sales from short videos in the app, two rows and five
                rupees in all. Flipkart has nothing of the kind. */}
            <MoneyCard label="Advertisement" value={payoutTotal.ads}
              caption={splitCaption((p) => p.ads)}
              selected={payPart === "ads"} onClick={() => setPayPart(payPart === "ads" ? null : "ads")} />
            <MoneyCard label="Platform fines" value={payoutTotal.fines}
              caption={splitCaption((p) => p.fines)}
              selected={payPart === "fines"} onClick={() => setPayPart(payPart === "fines" ? null : "fines")} />
            <MoneyCard label="Affiliate / influencer fee" value={payoutTotal.recovery}
              caption={splitCaption((p) => p.recovery)}
              selected={payPart === "recovery"} onClick={() => setPayPart(payPart === "recovery" ? null : "recovery")} />
            <MoneyCard label="Compensation" value={payoutTotal.compensation}
              caption={splitCaption((p) => p.compensation)}
              selected={payPart === "compensation"} onClick={() => setPayPart(payPart === "compensation" ? null : "compensation")} />
          </div>

          {/* How far the files actually go. Without it a quiet week and a
              folder nobody has synced look exactly the same on this screen. */}
          {syncedTill.length ? (
            <div className="mb-3 flex flex-wrap items-center gap-x-4 gap-y-1 rounded-card border border-ink-200 bg-ink-50 px-3 py-2 text-[12.5px]">
              <span className="font-semibold uppercase tracking-[0.07em] text-ink-500">Synced till</span>
              {syncedTill.map((s) => {
                // Payouts run a few days behind, so a week is the point at
                // which the folder, not the marketplace, is the likely reason.
                const days = Math.round(
                  (Date.parse(`${istToday()}T00:00:00+05:30`) - Date.parse(`${s.date}T00:00:00+05:30`)) / 86400000);
                return (
                  <span key={s.platform} className="flex items-center gap-1.5">
                    <span className="text-ink-600">{s.platform}</span>
                    <strong className="text-ink-900">{prettyDay(s.date)}</strong>
                    {days > 7 ? <Badge tone="warn">{days} days old</Badge> : null}
                  </span>
                );
              })}
            </div>
          ) : null}

          <p className="mb-4 text-[13px] text-ink-600">
            Payment date wise · <strong className="tabular text-ink-900">{count(payoutTotal.lines)}</strong> order lines
            {"  ·  "}Other adjustments <strong className="tabular text-ink-900">{rupees(payoutTotal.other)}</strong>.
            A minus means the platform deducted it. These are the marketplace&rsquo;s own figures, added up as reported.
            {" "}Net settlement is what reached the bank, so it is already after TCS, TDS and GST — those are not
            shown here, which is why the cards do not add up to it.
            {" "}Click a card to see the orders behind it.
          </p>

          {payPart ? (
            <Card className="mb-4">
              <CardHeader>
                <CardTitle>{PART_LABEL[payPart]} &middot; order by order</CardTitle>
                <Button size="sm" onClick={() => setPayPart(null)}>Close</Button>
              </CardHeader>
              <CardBody>
                {/* The same plus/minus pair the SKU tab uses, so one habit works
                    on both. Clicking the open one clears it. */}
                {/* Two chips, not two cards: this sits inside a panel that is
                    already a card, and the table below it is the point. */}
                <div className="mb-3 flex flex-wrap items-center gap-2">
                  <SignChip tone="ok" label="Money in" value={partPlus}
                    note={`${count(partSummary.plusRows)} paid us`}
                    on={partSign === "plus"}
                    onClick={() => {
                      setPartReason("");
                      setPartSign(partSign === "plus" ? "" : "plus");
                    }} />
                  <SignChip tone="danger" label="Money out" value={partMinus}
                    note={`${count(partSummary.minusRows)} cost us`}
                    on={partSign === "minus"}
                    onClick={() => {
                      setPartReason("");
                      setPartSign(partSign === "minus" ? "" : "minus");
                    }} />
                  <span className="text-[11px] text-ink-400">
                    {Math.abs(partTotal - cardValue) < 1
                      ? <>adds up to <span className="tabular text-ink-600">{rupees(cardValue)}</span></>
                      : <span className="text-danger">
                          These do not add up to the card ({rupees(cardValue)}) &mdash; tell Claude.
                        </span>}
                  </span>
                </div>

                {/* One chip a reason, heaviest first. Clicking one leaves only
                    the orders filed under it; clicking it again clears it. */}
                {partReasons.length > 1 ? (
                  <div className="mb-3 flex flex-wrap gap-1.5">
                    {partReasons.map(([why, v]) => {
                      const on = partReason === why;
                      return (
                        <button
                          key={why} type="button" aria-pressed={on}
                          onClick={() => setPartReason(on ? "" : why)}
                          title={`The whole settlement of the ${count(v.rows)} orders where ${why.toLowerCase()} took the most. Not the ${why.toLowerCase()} charged across every order \u2014 that is on its own card.`}
                          className={[
                            "rounded-input border px-2.5 py-1 text-left text-[12px] transition-colors",
                            on ? (partSign === "plus" ? "border-brand-400 bg-brand-50" : "border-danger bg-danger-bg")
                               : "border-ink-200 bg-white hover:border-ink-300",
                          ].join(" ")}
                        >
                          <span className="text-ink-600">{why}</span>
                          <span className={`tabular ml-1.5 font-semibold ${partSign === "plus" ? "text-ok" : "text-danger"}`}>{rupees(v.total)}</span>
                          <span className="ml-1 text-[11px] text-ink-400">{count(v.rows)}</span>
                        </button>
                      );
                    })}
                    <span className="self-center text-[11px] text-ink-400">
                      whole orders, filed under their biggest reason &mdash; not the same as the cards above
                    </span>
                  </div>
                ) : null}

                <div className="mb-3 flex flex-wrap items-center gap-2">
                  <div className="relative min-w-52 flex-1">
                    <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-400" />
                    <Input value={partQuery} onChange={(e) => setPartQuery(e.target.value)}
                      placeholder="Order number, SKU or account" className="h-8 pl-8 text-[13px]" />
                  </div>
                  <span className="tabular text-[12px] text-ink-500">
                    {partQuery.trim() || partSign || partReason
                      ? `${count(partRows.length)} of ${count(allPartRows.length)}`
                      : `${count(allPartRows.length)} orders`}
                  </span>
                </div>

                <TableWrap inset>
                  <Table>
                    <thead><tr>
                      <Th>Order</Th><Th>SKU</Th><Th>Why</Th><Th>Paid on</Th><Th>Account</Th>
                      <Th className="text-right">Amount</Th>
                      <Th className="text-right">Share</Th>
                    </tr></thead>
                    <tbody>
                      {partRows.map((r) => (
                        <Tr key={r.order}>
                          <Td className="sku">{r.order}</Td>
                          <Td className="sku text-ink-600">
                            {r.sku}
                            {r.units > 1 ? (
                              <span className="ml-1.5 rounded-input bg-ink-100 px-1 py-0.5 text-[11px] font-semibold text-ink-600"
                                title={`${count(r.units)} units on this order \u2014 ${rupees(r.value / r.units)} each`}>
                                &times;{count(r.units)}
                              </span>
                            ) : null}
                          </Td>
                          <Td>{r.reason
                            ? <span className="text-[12px] text-ink-600">{r.reason}</span>
                            : <span className="text-ink-300">&mdash;</span>}</Td>
                          <Td className="text-ink-600">{r.day ? prettyDay(r.day) : <span className="text-ink-300">&mdash;</span>}</Td>
                          <Td className="text-ink-600">{r.account || <span className="text-ink-300">&mdash;</span>}</Td>
                          <Td className="tabular text-right font-medium"><Money v={r.value} /></Td>
                          <Td className="tabular text-right text-ink-500">
                            {partTotal ? `${Math.round((100 * r.value) / partTotal)}%` : "\u2014"}
                          </Td>
                        </Tr>
                      ))}
                      {!partRows.length ? (
                        <Empty colSpan={7}>
                          {partQuery.trim()
                            ? "No order here matches that. The panel lists the largest first, so try a shorter date range."
                            : partSign === "plus" ? "Nothing here was paid to us \u2014 every line under this heading is a deduction."
                            : partSign === "minus" ? "Nothing here cost us \u2014 every line under this heading was paid to us."
                            : "Nothing under this heading in the chosen range."}
                        </Empty>
                      ) : null}
                    </tbody>
                  </Table>
                </TableWrap>

                <p className="mb-2 mt-4 text-[12px] font-semibold uppercase tracking-[0.08em] text-ink-500">By account</p>
                <BarList
                  items={payoutRows
                    .map((p) => ({
                      name: `${p.firm} · ${p.platform}`,
                      // The fee card carries both columns, so its chart must too.
                      value: payPart === "commission" ? p.commission + p.fixed_fee : p[payPart],
                    }))
                    .filter((x) => x.value !== 0)}
                  colour={payPart === "settlement" || payPart === "compensation" ? FIN.over : FIN.short}
                  limit={20}
                  empty="Nothing under this heading in the chosen range."
                />
                <p className="mt-3 text-xs text-ink-500">
                  Bars are drawn on the size of each figure, so a deduction and a credit of the same size look
                  the same length; the amount beside it carries the sign.
                </p>
              </CardBody>
            </Card>
          ) : null}

          <Card className="mb-4">
            <CardHeader><CardTitle>Firm-wise payout</CardTitle></CardHeader>
            <CardBody className="p-0">
              <TableWrap inset>
                <Table>
                  <thead><tr>
                    <Th>Firm</Th><Th>Platform</Th>
                    <Th className="text-right">Orders</Th><Th className="text-right">Return shipping</Th>
                    <Th className="text-right">Commission</Th><Th className="text-right">Shipping fee</Th>
                    <Th className="text-right">Ads</Th><Th className="text-right">Recovery</Th>
                    <Th className="text-right">Net amount</Th>
                  </tr></thead>
                  <tbody>
                    {payoutRows.map((p) => (
                      <Tr key={`${p.platform}-${p.firm}`}>
                        <Td className="font-medium">{p.firm}</Td>
                        <Td className="text-ink-600">{p.platform}</Td>
                        <Td className="tabular text-right">{count(p.orders)}</Td>
                        <Td className="tabular text-right"><Money v={p.return_charges} /></Td>
                        <Td className="tabular text-right"><Money v={p.commission} /></Td>
                        <Td className="tabular text-right"><Money v={p.shipping} /></Td>
                        <Td className="tabular text-right"><Money v={p.ads} /></Td>
                        <Td className="tabular text-right"><Money v={p.recovery} /></Td>
                        <Td className="tabular text-right font-semibold"><Money v={p.settlement} /></Td>
                      </Tr>
                    ))}
                    {!payoutRows.length ? <Empty colSpan={9}>No settlement lines paid in this range.</Empty> : null}
                  </tbody>
                </Table>
              </TableWrap>
            </CardBody>
          </Card>

          <Card className="mb-4">
            <CardHeader><CardTitle>Settlement lines by account</CardTitle></CardHeader>
            <CardBody>
              <BarList
                items={settlementTotals.map(([name, v]) => ({ name, value: v.lines }))}
                colour={FIN.spend} money={false} limit={12}
                empty="No payment files synced yet."
              />
            </CardBody>
          </Card>

        </>
      )}

      {tab === "skusettlement" && (
        <>
          <p className="mb-4 text-[13px] leading-relaxed text-ink-600">
            What the platform actually paid out, averaged per order and per delivered unit. One paid line is
            one unit, and an order can run to several of them; returns and RTOs arrive as negative lines and
            are left out rather than subtracted, so this stays the figure a sale fetches.
            {" "}Everything on this tab reads the <strong className="text-ink-800">payment date</strong> — the day the
            money arrived, not the day the parcel went out. A settlement file pays for dispatches from weeks
            earlier, so the two never line up.
          </p>

          <OrderLookup />

          {/* The headline on its own: the two averages everybody wants. The
              eleven firm and platform cards are a click away, and open
              themselves whenever a platform filter is on, so a filtered table
              never has its cause hidden. */}
          <div className="mb-3 rounded-card border border-ink-200 bg-white px-4 py-3.5 shadow-card">
            <div className="flex flex-wrap items-end gap-x-10 gap-y-3">
              <div>
                <div className="text-[12px] leading-tight text-ink-500">Average per order</div>
                <div className="tabular mt-1 text-[26px] font-semibold leading-none text-ink-900">
                  {allDelivered.orders ? rupees(allDelivered.perOrder) : <span className="text-ink-400">&mdash;</span>}
                </div>
              </div>
              <div>
                <div className="text-[12px] leading-tight text-ink-500">Average per unit</div>
                <div className="tabular mt-1 text-[26px] font-semibold leading-none text-ink-900">
                  {allDelivered.units ? rupees(allDelivered.avg) : <span className="text-ink-400">&mdash;</span>}
                </div>
              </div>
              <div className="tabular text-[12px] leading-relaxed text-ink-500">
                {count(allDelivered.orders)} orders &middot; {count(allDelivered.units)} units
                &middot; {rupees(allDelivered.total)} received
              </div>
              <Button size="sm" className="ml-auto"
                onClick={() => {
                  if (breakdownOpen) { setShowAvgBreakdown(false); setSettlePlatform(""); }
                  else setShowAvgBreakdown(true);
                }}>
                {breakdownOpen ? "Hide breakdown" : "Breakdown by firm & platform"}
              </Button>
            </div>
          </div>

          {breakdownOpen && (
            <>
              <div className="mb-3 grid grid-cols-2 gap-3 lg:grid-cols-3 xl:grid-cols-6">
                <AvgCard row={allDelivered} label="All firms" />
                {props.delivered.firms.map((f) => <AvgCard key={f.name} row={f} />)}
              </div>

              <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
                <AvgCard row={allDelivered} label="All platforms"
                  selected={settlePlatform === ""} onClick={() => setSettlePlatform("")} />
                {["Meesho", "Flipkart", "Amazon"].map((name) => {
                  const row = props.delivered.platforms.find((p) => p.name === name)
                    ?? { name, units: 0, total: 0, avg: 0, orders: 0, perOrder: 0 };
                  return (
                    <AvgCard key={name} row={row}
                      selected={settlePlatform === name}
                      onClick={() => setSettlePlatform(settlePlatform === name ? "" : name)} />
                  );
                })}
              </div>
            </>
          )}

          <div className="mb-4 grid gap-3 sm:grid-cols-2">
            <button onClick={() => setGapFilter(gapFilter === "plus" ? "" : "plus")} className="text-left">
              <Card className={gapFilter === "plus" ? "border-brand-400 ring-2 ring-brand-500/20" : ""}>
                <CardBody className="flex items-center gap-3">
                  <TrendingUp className="h-6 w-6 text-ok" strokeWidth={1.75} />
                  <div>
                    <div className="text-[11px] font-semibold uppercase tracking-[0.07em] text-ink-500">Top plus</div>
                    <div className="mt-0.5 text-[24px] font-semibold leading-none tabular text-ok">{rupees(plusTotal)}</div>
                    <div className="mt-1 text-[11px] text-ink-500">
                      {topPlus
                        ? <>Most of it: <span className="sku">{topPlus.master}</span> &middot; {inr(topPlus.perUnit)} / unit &middot; {count(topPlus.units)} units</>
                        : "Settling above the target price"}
                    </div>
                  </div>
                </CardBody>
              </Card>
            </button>
            <button onClick={() => setGapFilter(gapFilter === "minus" ? "" : "minus")} className="text-left">
              <Card className={gapFilter === "minus" ? "border-orange-300 ring-2 ring-danger/20" : ""}>
                <CardBody className="flex items-center gap-3">
                  <TrendingDown className="h-6 w-6 text-danger" strokeWidth={1.75} />
                  <div>
                    <div className="text-[11px] font-semibold uppercase tracking-[0.07em] text-ink-500">Top minus</div>
                    <div className="mt-0.5 text-[24px] font-semibold leading-none tabular text-danger">{rupees(minusTotal)}</div>
                    <div className="mt-1 text-[11px] text-ink-500">
                      {topMinus
                        ? <>Most of it: <span className="sku">{topMinus.master}</span> &middot; {inr(topMinus.perUnit)} / unit &middot; {count(topMinus.units)} units</>
                        : "Settling below the target price"}
                    </div>
                  </div>
                </CardBody>
              </Card>
            </button>
          </div>

          <Card className="mb-4">
            <CardHeader><CardTitle>Biggest gaps against the target price</CardTitle></CardHeader>
            <CardBody className="space-y-3">
              <DivergingBars items={gapByMaster} empty="No settlement lines matched a SKU yet." />
              <p className="text-xs leading-relaxed text-ink-500">
                Left and red is settling <strong>below</strong> the target price; right and green is above.
                A gap is not by itself a loss &mdash; it is the difference from what the pricing sheet expects,
                and the reason has to be read off the settlement file.
                {" "}Only paid lines count as units here: returns arrive as their own negative lines and are
                left out, so this compares what a <strong>sale</strong> fetches against the target. What returns
                cost is on the Marketplace Settlements tab, under return shipping.
              </p>
            </CardBody>
          </Card>

          <div className="mb-3 relative max-w-sm">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-400" />
            <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search SKU" className="h-8 pl-8 text-[13px]" />
          </div>

          <TableWrap>
            <Table>
              <thead><tr><Th>Master SKU</Th><Th>Listed SKU</Th><Th>Platform</Th><Th>Listing</Th><Th className="text-right">Units</Th><Th className="text-right">Target price</Th><Th className="text-right">Received / unit</Th><Th className="text-right">Received</Th><Th className="text-right">Per unit</Th><Th className="text-right">Code</Th><Th className="text-right">Total</Th></tr></thead>
              <tbody>
                {gapGroups.slice(0, 400).map((g) => {
                  const open = openMasters.has(g.master);
                  const only = g.children.length === 1;
                  return (
                    <Fragment key={g.master}>
                      <Tr className={open ? "bg-brand-50/40" : ""}>
                        <Td>
                          <button
                            onClick={() => setOpenMasters((prev) => {
                              const next = new Set(prev);
                              if (!next.delete(g.master)) next.add(g.master);
                              return next;
                            })}
                            disabled={only}
                            className="flex items-center gap-1.5 text-left disabled:cursor-default"
                            aria-expanded={open}
                          >
                            <ChevronRight
                              className={cn("h-3.5 w-3.5 shrink-0 text-ink-400 transition-transform", open && "rotate-90", only && "invisible")}
                              strokeWidth={2.5}
                            />
                            <span className="sku font-medium">{g.master}</span>
                          </button>
                        </Td>
                        <Td className="text-ink-500">
                          {only ? <span className="sku text-ink-600">{g.children[0]!.sku}</span>
                                : `${g.children.length} listed SKUs`}
                        </Td>
                        <Td>{g.platforms.join(", ")}</Td>
                        <Td>
                          <span className="flex flex-wrap gap-1">
                            {g.ownCount ? (
                              <Badge title={`${count(g.ownUnits)} units on our own listing`}>
                                {g.mappingCount ? `${g.ownCount} Own` : "Own"}
                              </Badge>
                            ) : null}
                            {g.mappingCount ? (
                              <Badge tone="warn" title={`${count(g.mappingUnits)} units on Flipkart mapping`}>
                                {g.ownCount ? `${g.mappingCount} Mapping` : "Mapping"}
                              </Badge>
                            ) : null}
                          </span>
                        </Td>
                        <Td className="tabular text-right">{count(g.units)}</Td>
                        <Td
                          className="tabular text-right text-ink-600"
                          title={g.children.length > 1
                            ? `Weighted across ${g.children.length} listings, each against its own rule`
                            : undefined}
                        >
                          {rupees(g.target)}
                        </Td>
                        <Td className="tabular text-right text-ink-800">{rupees(g.receivedPerUnit)}</Td>
                        <Td className="tabular text-right font-medium text-ink-900">{rupees(g.received)}</Td>
                        <Td className={g.perUnit >= 0 ? "tabular text-right text-ok" : "tabular text-right text-danger"}>
                          {g.perUnit >= 0 ? "+" : ""}{inr(g.perUnit)}
                        </Td>
                        <CodeCell value={g.code} />
                        <Td className={g.total >= 0 ? "tabular text-right font-semibold text-ok" : "tabular text-right font-semibold text-danger"}>
                          {g.total >= 0 ? "+" : ""}{inr(g.total)}
                        </Td>
                      </Tr>
                      {open && !only ? g.children.map((r) => (
                        <Tr key={`${r.master}|${r.sku}|${r.platform}`} className="bg-ink-50/50">
                          <Td />
                          <Td className="pl-6"><span className="sku text-ink-700">{r.sku}</span></Td>
                          <Td className="text-ink-600">{r.platform}</Td>
                          <Td>{r.mapping ? <Badge tone="warn">Mapping</Badge> : <Badge>Own</Badge>}</Td>
                          <Td className="tabular text-right text-ink-700">{count(r.units)}</Td>
                          <Td className="tabular text-right text-ink-600">{rupees(r.target)}</Td>
                          <Td className="tabular text-right text-ink-700">{rupees(r.receivedPerUnit)}</Td>
                          <Td className="tabular text-right text-ink-800">{rupees(r.received)}</Td>
                          <Td className={r.perUnit >= 0 ? "tabular text-right text-ok" : "tabular text-right text-danger"}>
                            {r.perUnit >= 0 ? "+" : ""}{inr(r.perUnit)}
                          </Td>
                          <CodeCell value={r.code} cost={r.cost} />
                          <Td className={r.total >= 0 ? "tabular text-right text-ok" : "tabular text-right text-danger"}>
                            {r.total >= 0 ? "+" : ""}{inr(r.total)}
                          </Td>
                        </Tr>
                      )) : null}
                    </Fragment>
                  );
                })}
                {!gaps.length ? <Empty colSpan={11}>No settlement lines can be compared yet. Prices must be saved for the SKU first.</Empty> : null}
              </tbody>
            </Table>
          </TableWrap>
        </>
      )}

      {tab === "pricing" && (
        <>
          <Card className="mb-4">
            <CardHeader className="flex-wrap">
              <div>
                <CardTitle>Where one selling price goes</CardTitle>
                <p className="mt-0.5 text-[13px] text-ink-500">Meesho price, broken into what it has to cover</p>
              </div>
              {/* 223 priced SKUs is too many to hunt through in a dropdown. */}
              <SkuPicker
                className="w-full sm:w-72"
                options={pricedSkus.map((p) => ({ code: p.sku, hint: p.product ?? p.category }))}
                value={stack?.row.sku ?? ""}
                onPick={(code) => setStackSku(code)}
                placeholder="Search a priced SKU…"
              />
            </CardHeader>
            <CardBody>
              {stack ? (
                <StackBar segments={stack.segments} total={stack.total} />
              ) : (
                <p className="py-8 text-center text-sm text-ink-500">
                  No SKU has a saved price yet. Fill in a purchase cost below and the breakdown appears here.
                </p>
              )}
            </CardBody>
          </Card>

          <Card className="mb-4">
            <CardHeader>
              <CardTitle>Category margins</CardTitle>
              <span className="text-[11px] text-ink-500">Applying writes the business margin onto every priced SKU of that category</span>
            </CardHeader>
            <CardBody className="p-0">
              <TableWrap inset className="border-0">
                <Table>
                  <thead><tr><Th>Category</Th><Th className="text-right">Business margin %</Th><Th className="text-right">Flipkart mapping margin %</Th><Th /></tr></thead>
                  <tbody>
                    {props.categories.map((c) => {
                      const saved = props.margins.find((m) => m.category === c.trim().toLowerCase());
                      return (
                        <Tr key={c}>
                          <Td className="font-medium">{c}</Td>
                          <Td className="text-right"><Input id={`m-${c}`} type="number" min={0} max={99} step="1" defaultValue={saved?.margin ?? 30} className="ml-auto h-8 w-24 text-right tabular" /></Td>
                          <Td className="text-right"><Input id={`mm-${c}`} type="number" min={0} max={99} step="1" defaultValue={saved?.mapping ?? 10} className="ml-auto h-8 w-24 text-right tabular" /></Td>
                          <Td className="text-right">
                            <Button size="sm" variant="primary" onClick={async () => {
                              const m = Number((document.getElementById(`m-${c}`) as HTMLInputElement)?.value);
                              const mm = Number((document.getElementById(`mm-${c}`) as HTMLInputElement)?.value);
                              after(await applyCategoryMargin(c, m, mm));
                            }}>Apply</Button>
                          </Td>
                        </Tr>
                      );
                    })}
                  </tbody>
                </Table>
              </TableWrap>
            </CardBody>
          </Card>

          <p className="mb-2 text-[12px] leading-relaxed text-ink-500">
            The mapping price drops advertisement altogether — on Flipkart&rsquo;s mapping the ad is not ours to pay —
            and works to the tighter mapping margin. Settings has the full rules.
          </p>
          <div className="mb-2 flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] uppercase tracking-wider text-ink-500">View</span>
            <button
              onClick={() => setPricingGrouped(true)}
              className={cn("rounded-md border px-3 py-1.5 text-[13px] font-medium transition-colors",
                pricingGrouped ? "border-transparent bg-brand-700 text-white" : "border-ink-200 bg-white text-ink-600 hover:bg-ink-100")}
            >By product ({count(pricingProducts)})</button>
            <button
              onClick={() => setPricingGrouped(false)}
              className={cn("rounded-md border px-3 py-1.5 text-[13px] font-medium transition-colors",
                !pricingGrouped ? "border-transparent bg-brand-700 text-white" : "border-ink-200 bg-white text-ink-600 hover:bg-ink-100")}
            >Every SKU ({count(pricingRows.length)})</button>

            <div className="relative ml-auto min-w-56 flex-1 sm:flex-none sm:basis-72">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-400" />
              <Input value={pricingQuery} onChange={(e) => setPricingQuery(e.target.value)}
                placeholder="Search SKU, product, category, HSN"
                className="h-8 pl-8 text-[13px]" />
            </div>
            {pricingQuery.trim() ? (
              <button type="button" onClick={() => setPricingQuery("")}
                className="rounded-md border border-ink-200 px-2 py-1.5 text-[12px] text-ink-600 hover:border-ink-300">
                Clear
              </button>
            ) : null}
          </div>
          <TableWrap>
            <Table>
              <thead><tr>
                <Th>SKU</Th><Th>Category</Th><Th className="text-right">Purchase</Th><Th>HSN</Th>
                <Th className="text-right">GST %</Th><Th className="text-right">Transport</Th>
                <Th className="text-right">Packaging</Th><Th className="text-right">Ads %</Th><Th className="text-right">Margin %</Th>
                <Th className="text-right" title="Across the counter: no return burden, no advertising, no courier bag and no marketplace fee. The margin is set per category, like the mapping margin.">Shop price</Th>
                <Th className="text-right">Meesho price</Th><Th className="text-right">Flipkart price</Th><Th className="text-right" title="Flipkart mapping: the tighter mapping margin, and no advertisement — we are not paying for the ad on a mapped listing">Mapping price</Th>
                <Th />
              </tr></thead>
              <tbody>
                {!pricingGroups.length ? (
                  <Empty colSpan={13}>
                    {pricingQuery.trim() ? "No SKU here matches that." : "No priced SKUs yet."}
                  </Empty>
                ) : null}
                {pricingGroups.map((g) => {
                  if (!g.product) return <PricingTr key={g.key} p={g.rows[0]!} onEdit={setEditPricing} />;
                  const open = pricingOpen(g.product);
                  // Only the purchase cost is worth adding up across sizes; a
                  // selling price or a GST rate belongs to the size that has it.
                  const purchase = g.rows.reduce((a, p) => a + (p.purchase ?? 0), 0);
                  const unpriced = g.rows.filter((p) => p.meeshoPrice == null).length;
                  const cats = [...new Set(g.rows.map((p) => p.category))];
                  return (
                    <Fragment key={g.key}>
                      <Tr className={open ? "bg-brand-50/40" : ""}>
                        <Td>
                          <ProductName product={g.product} sizes={g.rows.length} open={open}
                            onToggle={() => togglePricing(g.product!)} />
                        </Td>
                        <Td className="text-ink-600">{cats.join(", ")}</Td>
                        <Td className="tabular text-right text-ink-600">{purchase ? inr(purchase) : "—"}</Td>
                        <Td><PerSize /></Td>
                        <Td className="text-right"><PerSize /></Td>
                        <Td className="text-right"><PerSize /></Td>
                        <Td className="text-right"><PerSize /></Td>
                        <Td className="text-right"><PerSize /></Td>
                        <Td className="text-right"><PerSize /></Td>
                        <Td className="text-right" colSpan={3}>
                          {unpriced === 0
                            ? <Badge tone="ok">All {g.rows.length} priced</Badge>
                            : <Badge tone="warn">{unpriced} of {g.rows.length} not set</Badge>}
                        </Td>
                        <Td />
                      </Tr>
                      {open ? g.rows.map((p) => <PricingTr key={p.sku} p={p} onEdit={setEditPricing} indent />) : null}
                    </Fragment>
                  );
                })}
              </tbody>
            </Table>
          </TableWrap>
        </>
      )}

      {editPricing ? (
        <PricingDialog
          row={editPricing}
          siblings={editPricing.product
            ? props.pricing.filter((p) => p.product === editPricing.product && p.sku !== editPricing.sku)
            : []}
          onClose={() => setEditPricing(null)}
          onDone={(r) => {
            setNote({ ok: r.ok, text: r.message });
            if (r.ok) { setEditPricing(null); startTransition(() => router.refresh()); }
          }}
        />
      ) : null}
    </>
  );
}

/**
 * The levers behind one SKU's price. Nothing here stores a price: the price is
 * worked out from these every time it is shown, so the figure in the table and
 * the one in the Listing Kit move together.
 */
function PricingDialog({ row, siblings, onClose, onDone }: {
  row: PricingRow;
  /** The other sizes of the same product, so one cost can fill them all in. */
  siblings: PricingRow[];
  onClose: () => void;
  onDone: (r: { ok: boolean; message: string }) => void;
}) {
  const [purchase, setPurchase] = useState(String(row.purchase ?? ""));
  const [apply, setApply] = useState<Set<string>>(new Set());
  const [gst, setGst] = useState(String(row.gstPercent ?? ""));
  const [hsn, setHsn] = useState(row.hsn ?? "");
  const [transport, setTransport] = useState(String(row.transport ?? ""));
  const [ads, setAds] = useState(String(row.adPercent ?? ""));
  const [margin, setMargin] = useState(String(row.marginPercent ?? ""));
  const [busy, setBusy] = useState(false);

  // What the same rate per metre, kilo or piece comes to for the other sizes.
  const spread = suggestSizePrices(
    row.sku,
    { purchase: Number(purchase) || 0, transport: Number(transport) || 0 },
    siblings.map((p) => ({ sku: p.sku, purchase: p.purchase, transport: p.transport })),
  );

  const step = (value: string, set: (v: string) => void, by: number, min = 0, max = 99) => () => {
    const n = Number(value) || 0;
    set(String(Math.min(max, Math.max(min, Math.round((n + by) * 100) / 100))));
  };

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-brand-950/50 p-4 backdrop-blur-sm sm:p-8" onClick={onClose}>
      <div className="w-full max-w-lg rounded-card border border-ink-200 bg-white shadow-pop" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between gap-3 border-b border-ink-200 px-5 py-3.5">
          <h3 className="min-w-0 text-[15px] font-semibold text-ink-900">
            <span className="sku">{row.sku}</span>
          </h3>
          <button onClick={onClose} className="text-ink-400 transition-colors hover:text-ink-900" aria-label="Close">
            <X className="h-4 w-4" strokeWidth={2} />
          </button>
        </div>

        <div className="space-y-3 p-5">
          <div className="grid grid-cols-2 gap-3">
            <label className="block">
              <span className="mb-1.5 block text-xs font-medium text-ink-600">Purchase cost (₹)</span>
              <Input type="number" min="0" step="0.01" value={purchase} onChange={(e) => setPurchase(e.target.value)} />
            </label>
            <label className="block">
              <span className="mb-1.5 block text-xs font-medium text-ink-600">Transport (₹)</span>
              <Input type="number" min="0" step="0.01" value={transport} onChange={(e) => setTransport(e.target.value)} />
            </label>
            <label className="block">
              <span className="mb-1.5 block text-xs font-medium text-ink-600">GST %</span>
              <Input type="number" min="0" max="100" step="0.5" value={gst} onChange={(e) => setGst(e.target.value)} />
            </label>
            <label className="block">
              <span className="mb-1.5 block text-xs font-medium text-ink-600">HSN code</span>
              <Input value={hsn} onChange={(e) => setHsn(e.target.value)} className="sku" />
            </label>
          </div>

          {spread ? (
            <div className="rounded-input border border-ink-200 bg-ink-50/60 p-3">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <span className="text-xs font-medium text-ink-700">Other sizes of {row.product}</span>
                <span className="tabular text-[11px] text-ink-500">
                  {[
                    spread.purchaseRate != null ? `${rupees(spread.purchaseRate)} purchase` : null,
                    spread.transportRate != null ? `${rupees(spread.transportRate)} transport` : null,
                  ].filter(Boolean).join(" · ")} per unit
                </span>
              </div>
              <ul className="mt-2 space-y-2">
                {spread.rows.map((r) => (
                  <li key={r.sku} className="flex items-start gap-2 text-[12px]">
                    <input
                      type="checkbox" className="mt-0.5 h-3.5 w-3.5 accent-brand-600 disabled:opacity-40"
                      checked={apply.has(r.sku)} disabled={!!r.warning}
                      onChange={() => setApply((prev) => {
                        const next = new Set(prev);
                        if (!next.delete(r.sku)) next.add(r.sku);
                        return next;
                      })}
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="sku truncate text-ink-700">{r.sku}</span>
                        {r.warning ? <Badge tone="warn">{r.warning}</Badge> : null}
                      </div>
                      <div className="mt-0.5 space-y-0.5">
                        {r.purchase ? (
                          <div className="flex items-baseline gap-2">
                            <span className="w-16 shrink-0 text-[11px] text-ink-500">Purchase</span>
                            <span className="tabular flex-1 text-right text-ink-500">
                              {r.purchase.current == null ? "—" : inr(r.purchase.current)}
                            </span>
                            <span className="tabular w-20 text-right font-medium text-ink-900">{inr(r.purchase.suggested)}</span>
                          </div>
                        ) : null}
                        {r.transport ? (
                          <div className="flex items-baseline gap-2">
                            <span className="w-16 shrink-0 text-[11px] text-ink-500">Transport</span>
                            <span className="tabular flex-1 text-right text-ink-500">
                              {r.transport.current == null ? "—" : inr(r.transport.current)}
                            </span>
                            <span className="tabular w-20 text-right font-medium text-ink-900">{inr(r.transport.suggested)}</span>
                          </div>
                        ) : null}
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
              <p className="mt-2 text-[11px] leading-relaxed text-ink-500">
                Scaled from the number at the end of the code. That number carries no unit — 0.9 kg and 400 g
                both read as a number — so a row that looks wrong is flagged and cannot be ticked. Nothing is
                written until you save.
              </p>
            </div>
          ) : null}

          <Stepper label="Advertisement %" value={ads} onChange={setAds} onStep={step} />
          <Stepper label="Margin %" value={margin} onChange={setMargin} onStep={step} />

          <p className="text-xs leading-relaxed text-ink-500">
            Advertisement and margin are taken out of the selling price, not added on top, so the two together
            have to stay under 100. Packaging and the return burden are not here — packaging comes from the
            recipe, and the burden from real dispatches.
          </p>

          <div className="flex justify-end gap-2 pt-1">
            <Button onClick={onClose}>Cancel</Button>
            <Button variant="primary" disabled={busy} onClick={async () => {
              setBusy(true);
              const res = await savePricing({
                sku: row.sku, purchase_cost: purchase || "0", gst_percent: gst || "0", hsn_code: hsn,
                transport_cost: transport || "0", advertisement_percent: ads || "0", margin_percent: margin || "0",
              });
              // Each ticked size keeps its own GST, HSN and margins; purchase
              // and transport come from the rate, and a figure the rate cannot
              // work out is left as it was rather than zeroed.
              let alsoSaved = 0;
              if (res.ok) {
                for (const r of apply) {
                  const sib = siblings.find((p) => p.sku === r);
                  const hit = spread?.rows.find((x) => x.sku === r);
                  if (!sib || !hit) continue;
                  const out = await savePricing({
                    sku: sib.sku,
                    purchase_cost: String(hit.purchase?.suggested ?? sib.purchase ?? 0),
                    gst_percent: String(sib.gstPercent ?? 0), hsn_code: sib.hsn ?? "",
                    transport_cost: String(hit.transport?.suggested ?? sib.transport ?? 0),
                    advertisement_percent: String(sib.adPercent ?? 0),
                    margin_percent: String(sib.marginPercent ?? 0),
                  });
                  if (out.ok) alsoSaved++;
                }
              }
              onDone(alsoSaved
                ? { ok: res.ok, message: `${res.message} ${alsoSaved} other size${alsoSaved === 1 ? "" : "s"} updated.` }
                : res);
              setBusy(false);
            }}>{busy ? "Saving…" : "Save pricing"}</Button>
          </div>
        </div>
      </div>
    </div>
  );
}

/** A percentage with its own plus and minus, which is how these get tuned. */
function Stepper({ label, value, onChange, onStep }: {
  label: string; value: string; onChange: (v: string) => void;
  onStep: (value: string, set: (v: string) => void, by: number) => () => void;
}) {
  return (
    <div className="flex items-end gap-2">
      <label className="flex-1">
        <span className="mb-1.5 block text-xs font-medium text-ink-600">{label}</span>
        <Input type="number" min="0" max="100" step="0.5" value={value} onChange={(e) => onChange(e.target.value)} />
      </label>
      <Button size="icon" title={`${label} down 1`} onClick={onStep(value, onChange, -1)}><Minus className="h-4 w-4" strokeWidth={2} /></Button>
      <Button size="icon" title={`${label} up 1`} onClick={onStep(value, onChange, 1)}><Plus className="h-4 w-4" strokeWidth={2} /></Button>
    </div>
  );
}
