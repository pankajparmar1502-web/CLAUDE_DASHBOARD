"use client";
import { useMemo, useState, useTransition } from "react";
import { Search, Store } from "lucide-react";
import { PageHeader } from "@/components/page-header";
import { ExportButtons } from "@/components/export-buttons";
import { CatalogImport } from "./catalog-import";
import { Card, CardBody, CardHeader, CardTitle, StatCard } from "@/components/ui/card";
import { Donut, StackedRows } from "@/components/ui/charts";
import { TabStrip } from "@/components/ui/tabs";
import { Input, Select } from "@/components/ui/input";
import { TableWrap, Table, Th, Td, Tr, Empty } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { setShopOnly } from "../skus/actions";
import { count, rupees } from "@/lib/utils";
import { mapRawSku } from "../skus/actions";
import { useRouter } from "next/navigation";

export type CatalogItem = {
  id: string; account: string; sku: string; catalogId: string | null; product: string | null;
  price: number | null; status: string; category: string; master: string | null; mismatch: boolean;
};

/**
 * A listing with no Master SKU behind it, matched where it stands.
 *
 * The mismatch list used to be a dead end: it named the problem and sent the
 * reader to another screen to fix it, one SKU at a time.
 */
function MatchCell({ sku, masterCodes }: { sku: string; masterCodes: string[] }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pick, setPick] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  if (!open) {
    return (
      <span className="flex items-center gap-2">
        <Badge tone="danger">No match</Badge>
        <button type="button" onClick={() => setOpen(true)}
          className="rounded-input border border-ink-200 px-2 py-0.5 text-[12px] font-medium text-ink-600 hover:border-ink-300">
          Match
        </button>
      </span>
    );
  }

  const known = masterCodes.some((c) => c.toLowerCase() === pick.trim().toLowerCase());

  async function save() {
    setBusy(true); setProblem(null);
    const res = await mapRawSku(sku, pick.trim());
    setBusy(false);
    if (!res.ok) { setProblem(res.message); return; }
    setOpen(false);
    router.refresh();
  }

  return (
    <span className="block w-64">
      <span className="flex items-center gap-1">
        {/*
          A plain list of suggestions drawn by the browser itself. The floating
          one this replaced was clipped by the table's own sideways scroll, so
          the box took text and showed nothing to choose from.
        */}
        <Input list="catalog-master-skus" value={pick} autoFocus
          onChange={(e) => setPick(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter" && known && !busy) void save(); }}
          placeholder="Type the Master SKU" className="h-7 w-44 text-[12px]" />
        <button type="button" disabled={!known || busy} onClick={() => void save()}
          className="rounded-input bg-ink-900 px-2 py-1 text-[12px] font-medium text-white disabled:opacity-40">
          {busy ? "Saving\u2026" : "Merge"}
        </button>
      </span>
      <datalist id="catalog-master-skus">
        {masterCodes.map((c) => <option key={c} value={c} />)}
      </datalist>
      {pick.trim() && !known
        ? <span className="block text-[11px] text-ink-400">Pick a Master SKU from the list.</span>
        : null}
      {problem ? <span className="block text-[11px] text-danger">{problem}</span> : null}
      <button type="button" onClick={() => setOpen(false)}
        className="mt-0.5 text-[11px] text-ink-500 hover:underline">Cancel</button>
    </span>
  );
}

const LIVE = ["Live", "Active"];

/**
 * Which bar a listing belongs in.
 *
 * "Blocked / other" used to swallow anything that was not live or out of
 * stock, so a listing whose status was simply not known yet was drawn in the
 * blocked colour - a red bar for an account with nothing blocked in it.
 * Unknown now stands on its own.
 */
const BUCKETS = ["Live", "Out of stock", "Blocked", "Status unknown", "Not listed"] as const;
const BUCKET_COLOURS: Record<string, string> = {
  Live: "#3c5a24", "Out of stock": "#b8923f", Blocked: "#b4401a",
  "Status unknown": "#c7b9a4", "Not listed": "#9d978a",
};
const bucketOf = (status: string) =>
  LIVE.includes(status) ? "Live"
    : /out of stock/i.test(status) ? "Out of stock"
      : /unknown/i.test(status) ? "Status unknown"
        : "Blocked";
const CATEGORIES = ["Seeds", "Plants", "Chemicals", "Tools", "Media", "Irrigation", "Misc"];

export function CatalogView({ platform, rows, pending, accounts, masterCodes }: {
  platform: string; rows: CatalogItem[]; pending: CatalogItem[]; accounts: string[];
  masterCodes: string[];
}) {
  const [tab, setTab] = useState<"listed" | "pending" | "mismatch">("listed");
  const [account, setAccount] = useState("");
  const [status, setStatus] = useState("");
  const [category, setCategory] = useState("");
  const [query, setQuery] = useState("");

  const mismatch = rows.filter((r) => r.mismatch);

  const refresh = useRouter();
  const [, startTransition] = useTransition();
  const [marking, setMarking] = useState<string | null>(null);

  const source = tab === "pending" ? pending : tab === "mismatch" ? mismatch : rows;
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return source.filter((r) =>
      (!account || r.account === account) &&
      (!status || r.status === status) &&
      (!category || r.category === category) &&
      (!q || r.sku.toLowerCase().includes(q) || (r.catalogId ?? "").toLowerCase().includes(q) || (r.product ?? "").toLowerCase().includes(q)));
  }, [source, account, status, category, query]);

  /**
   * How many rows each tab holds for what is selected.
   *
   * The counts used to be of everything, so picking one seller account left
   * three numbers on screen that belonged to all four.
   */
  const tabCounts = useMemo(() => {
    const q = query.trim().toLowerCase();
    const inScope = (r: CatalogItem) =>
      (!account || r.account === account) &&
      (!category || r.category === category) &&
      (!q || r.sku.toLowerCase().includes(q) || (r.catalogId ?? "").toLowerCase().includes(q) || (r.product ?? "").toLowerCase().includes(q));
    // The status picker applies to listed rows only: pending and mismatched
    // SKUs have no Meesho status to filter on.
    const listedRows = rows.filter((r) => inScope(r) && (!status || r.status === status));
    return {
      listed: listedRows.length,
      // One catalog carries several SKUs, so "69 blocked" and "48 blocked
      // catalogs" are both true. Meesho blocks the catalog, not the SKU, so
      // the second number is the one that says how much work there is.
      listedCatalogs: new Set(listedRows.map((r) => r.catalogId).filter(Boolean)).size,
      pending: pending.filter(inScope).length,
      mismatch: mismatch.filter(inScope).length,
    };
  }, [rows, pending, mismatch, account, category, query, status]);

  const statuses = useMemo(() => [...new Set(rows.map((r) => r.status))].sort(), [rows]);
  const live = rows.filter((r) => LIVE.includes(r.status)).length;
  const blocked = rows.filter((r) => r.status === "Blocked").length;
  const outOfStock = rows.filter((r) => r.status === "Out of Stock").length;
  const catalogs = new Set(rows.map((r) => r.catalogId).filter(Boolean)).size;
  // A catalog holds several SKUs, so "452 live" and "315 live catalogs" are
  // both true and people ask for whichever one they are working from.
  const catalogsWhere = (keep: (status: string) => boolean) =>
    new Set(rows.filter((r) => keep(r.status)).map((r) => r.catalogId).filter(Boolean)).size;

  const exportTable = () => ({
    title: `${platform} catalog`, name: `${platform.toLowerCase()}-catalog`,
    columns: ["Seller account", "SKU", "Master SKU", "Category", "Status", "Catalog ID", "Product", "Price"],
    rows: filtered.map((r) => [r.account, r.sku, r.master ?? "", r.category, r.status, r.catalogId ?? "", r.product ?? "", r.price ?? ""]),
  });

  /** Live, blocked, out of stock and never listed, as one whole. */
  const healthSlices = useMemo(() => {
    const tally = new Map<string, number>();
    for (const r of rows) {
      const k = bucketOf(r.status);
      tally.set(k, (tally.get(k) ?? 0) + 1);
    }
    tally.set("Not listed", pending.length);
    return BUCKETS
      .map((name) => ({ name, value: tally.get(name) ?? 0, colour: BUCKET_COLOURS[name]! }))
      .filter((sl) => sl.value > 0);
  }, [rows, pending.length]);

  /** Per seller account, how its listings are doing and how much is missing. */
  const byAccount = useMemo(() => {
    const m = new Map<string, Record<string, number>>();
    const bucket = (name: string) => {
      const e = m.get(name) ?? Object.fromEntries(BUCKETS.map((b) => [b, 0]));
      m.set(name, e);
      return e;
    };
    for (const r of rows) {
      const e = bucket(r.account);
      const key = bucketOf(r.status);
      e[key] = (e[key] ?? 0) + 1;
    }
    for (const r of pending) {
      const e = bucket(r.account);
      e["Not listed"] = (e["Not listed"] ?? 0) + 1;
    }
    return [...m.entries()].map(([name, parts]) => ({
      name,
      parts: Object.entries(parts).map(([key, value]) => ({ key, value })),
    }));
  }, [rows, pending]);

  /** Where the gaps sit by category, so a whole range can be spotted at once. */
  const byCategory = useMemo(() => {
    const m = new Map<string, { listed: number; missing: number }>();
    for (const r of rows) {
      const e = m.get(r.category || "Uncategorized") ?? { listed: 0, missing: 0 };
      e.listed++;
      m.set(r.category || "Uncategorized", e);
    }
    for (const r of pending) {
      const e = m.get(r.category || "Uncategorized") ?? { listed: 0, missing: 0 };
      e.missing++;
      m.set(r.category || "Uncategorized", e);
    }
    return [...m.entries()].map(([name, v]) => ({
      name,
      parts: [{ key: "Listed", value: v.listed }, { key: "Not listed", value: v.missing }],
    }));
  }, [rows, pending]);

  return (
    <>
      <PageHeader
        title={`${platform} Catalog`}
        subtitle="Listing status by seller account, and which Master SKUs are still not listed"
        actions={<ExportButtons build={exportTable} />}
      />

      <Card className="mb-4">
        <CardHeader><CardTitle>Import a catalog export</CardTitle></CardHeader>
        <CardBody>
          <p className="mb-3 text-[12px] text-ink-500">
            The catalog export or the inventory update file, either one. The export states the
            status; the inventory file is read from its stock count &mdash; 51 is blocked, 0 is
            paused, anything higher is live. A status you set by hand in this app is kept.
          </p>
          <CatalogImport firms={accounts} />
        </CardBody>
      </Card>

      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-5">
        <StatCard label="Catalogs / SKUs" value={<span>{count(catalogs)} <span className="text-ink-300">/</span> {count(rows.length)}</span>} />
        <StatCard label="Live" value={count(live)} tone="ok"
          caption={`${count(catalogsWhere((x) => LIVE.includes(x)))} catalogs`} />
        <StatCard label="Blocked" value={count(blocked)} tone={blocked ? "warn" : "default"}
          caption={`${count(catalogsWhere((x) => x === "Blocked"))} catalogs`} />
        <StatCard label="Out of stock" value={count(outOfStock)} tone={outOfStock ? "warn" : "default"}
          caption={`${count(catalogsWhere((x) => x === "Out of Stock"))} catalogs`} />
        <StatCard label="Not listed" value={count(pending.length)} tone={pending.length ? "warn" : "default"} caption="Across all accounts" />
      </div>

      <div className="mb-4 grid gap-3 lg:grid-cols-3">
        <Card>
          <CardHeader><CardTitle>Listing health</CardTitle></CardHeader>
          <CardBody>
            <Donut
              slices={healthSlices}
              centreLabel={`${platform} listings + gaps`}
              centreValue={count(rows.length + pending.length)}
            />
          </CardBody>
        </Card>
        <Card>
          <CardHeader><CardTitle>By seller account</CardTitle></CardHeader>
          <CardBody>
            <StackedRows
              rows={byAccount}
              keys={[...BUCKETS]}
              colours={BUCKET_COLOURS}
              empty="No listings synced yet."
            />
          </CardBody>
        </Card>
        <Card>
          <CardHeader><CardTitle>Where the gaps are</CardTitle></CardHeader>
          <CardBody>
            <StackedRows
              rows={byCategory}
              keys={["Listed", "Not listed"]}
              colours={{ Listed: "#3c5a24", "Not listed": "#9d978a" }}
              empty="No listings synced yet."
            />
          </CardBody>
        </Card>
      </div>

      <Card className="mb-4">
        <CardBody className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <Select value={account} onChange={(e) => setAccount(e.target.value)} className="h-8 w-48 text-[13px]">
              <option value="">All seller accounts</option>
              {accounts.map((a) => <option key={a} value={a}>{a}</option>)}
            </Select>
            <Select value={category} onChange={(e) => setCategory(e.target.value)} className="h-8 w-40 text-[13px]">
              <option value="">All categories</option>
              {CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
            </Select>
            {tab === "listed" && (
              <Select value={status} onChange={(e) => setStatus(e.target.value)} className="h-8 w-44 text-[13px]">
                <option value="">Any status</option>
                {statuses.map((s) => <option key={s} value={s}>{s}</option>)}
              </Select>
            )}
            <div className="relative min-w-52 flex-1">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-400" />
              <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="SKU, catalog ID or product" className="h-8 pl-8 text-[13px]" />
            </div>
          </div>
          <TabStrip value={tab} onChange={setTab} tabs={[
            {
              value: "listed", label: "Listed", count: tabCounts.listed,
              sub: tabCounts.listedCatalogs
                ? `· ${tabCounts.listedCatalogs.toLocaleString("en-IN")} catalog${tabCounts.listedCatalogs === 1 ? "" : "s"}`
                : undefined,
            },
            { value: "pending", label: "Pending — not listed", count: tabCounts.pending },
            { value: "mismatch", label: "SKU mismatch", count: tabCounts.mismatch },
          ]} />
          {tab === "mismatch" ? (
            <p className="text-xs text-ink-500">
              Case and spacing differences are not a mismatch. These SKUs have no Master SKU or allowed suffix that matches, so check the spelling or merge them on the SKUs page.
            </p>
          ) : null}
        </CardBody>
      </Card>

      <TableWrap>
        <Table>
          <thead><tr><Th>Seller account</Th><Th>SKU</Th><Th>Master SKU</Th><Th>Category</Th><Th>Status</Th><Th>Catalog ID</Th><Th className="text-right">Price</Th>{tab === "pending" ? <Th /> : null}</tr></thead>
          <tbody>
            {filtered.slice(0, 600).map((r) => (
              <Tr key={r.id}>
                <Td>{r.account}</Td>
                <Td><span className="sku">{r.sku}</span></Td>
                <Td>
                  {r.master
                    ? <span className="sku text-ink-600">{r.master}</span>
                    : <MatchCell sku={r.sku} masterCodes={masterCodes} />}
                </Td>
                <Td className="text-ink-600">{r.category || "—"}</Td>
                <Td>
                  {LIVE.includes(r.status) ? <Badge tone="ok">{r.status}</Badge>
                    : r.status === "Pending" ? <Badge tone="warn">Pending</Badge>
                    : r.status === "Blocked" ? <Badge tone="danger">Blocked</Badge>
                    : <Badge>{r.status}</Badge>}
                </Td>
                <Td className="sku text-[12px] text-ink-600">{r.catalogId || "—"}</Td>
                <Td className="tabular text-right">{r.price == null ? "—" : rupees(r.price)}</Td>
                {/* Marking it here is the point: a SKU is recognised as
                    shop-only exactly when someone is reading down this list
                    wondering why it has not been listed. */}
                {tab === "pending" ? (
                  <Td className="whitespace-nowrap text-right">
                    <Button
                      size="sm"
                      variant="ghost"
                      title="Shop / B2B only — take it out of every pending list"
                      disabled={marking === r.master}
                      onClick={() => {
                        if (!r.master) return;
                        startTransition(async () => {
                          setMarking(r.master as string);
                          const res = await setShopOnly(r.master as string, true);
                          setMarking(null);
                          if (res.ok) refresh.refresh();
                        });
                      }}
                    >
                      <Store className="h-4 w-4" strokeWidth={1.75} /> Shop only
                    </Button>
                  </Td>
                ) : null}
              </Tr>
            ))}
            {!filtered.length ? <Empty colSpan={tab === "pending" ? 8 : 7} /> : null}
          </tbody>
        </Table>
      </TableWrap>
      {filtered.length > 600 ? (
        <p className="mt-2 text-center text-xs text-ink-500">Showing the first 600 of {count(filtered.length)} &mdash; exports include every row.</p>
      ) : null}
    </>
  );
}
