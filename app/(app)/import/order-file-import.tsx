"use client";
import { useState } from "react";
import { CheckCircle2, CircleAlert, FileSpreadsheet } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/input";
import { ORDER_FILE_FIRMS } from "@/lib/firms";
import { parseOrderFile, type CsvOrder, type OrderFilePlatform } from "@/lib/order-csv";

type Totals = { imported: number; already: number; returns: number; cancelled: number };

const BATCH = 400;

/**
 * Loading a month from a marketplace order report — the months that predate the
 * dated Drive folders, and the returns and cancellations a shipping label
 * cannot know about.
 *
 * The file is read here in the browser, because a month of orders is far larger
 * than one request may carry, and sent to the server in batches. Orders already
 * in the database are left exactly as they are.
 */
export function OrderFileImport() {
  const [platform, setPlatform] = useState<OrderFilePlatform>("Meesho");
  const [firm, setFirm] = useState<string>(ORDER_FILE_FIRMS.Meesho[0] as string);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [totals, setTotals] = useState<Totals | null>(null);

  const firms: readonly string[] = ORDER_FILE_FIRMS[platform];

  function changePlatform(next: OrderFilePlatform) {
    setPlatform(next);
    const allowed: readonly string[] = ORDER_FILE_FIRMS[next];
    if (!allowed.includes(firm)) setFirm(allowed[0] ?? "");
  }

  async function asText(file: File): Promise<string> {
    if (!/\.xlsx?$/i.test(file.name)) return file.text();
    const { read, utils } = await import("xlsx");
    const book = read(await file.arrayBuffer(), { type: "array" });
    // Flipkart's report keeps the rows on an "Orders" sheet; others use the first.
    const name = book.SheetNames.find((s) => /order/i.test(s)) ?? book.SheetNames[0]!;
    return utils.sheet_to_csv(book.Sheets[name]!);
  }

  async function run(file: File) {
    setBusy(true);
    setProblem(null);
    setTotals(null);
    setNote(`Reading ${file.name}…`);
    try {
      const parsed = parseOrderFile(await asText(file), platform);
      if (parsed.errors.length) {
        setProblem(parsed.errors.slice(0, 5).join(" · "));
        setNote(null);
        return;
      }
      if (!parsed.orders.length) {
        setProblem("No importable orders were found in this file. Check that it is the order report and not a settlement or payment file.");
        setNote(null);
        return;
      }

      const span = parsed.from && parsed.to ? ` (${parsed.from} to ${parsed.to})` : "";
      const running: Totals = { imported: 0, already: 0, returns: 0, cancelled: 0 };

      for (let i = 0; i < parsed.orders.length; i += BATCH) {
        const batch: CsvOrder[] = parsed.orders.slice(i, i + BATCH);
        setNote(`${Math.min(i + BATCH, parsed.orders.length).toLocaleString("en-IN")} of ${parsed.orders.length.toLocaleString("en-IN")} orders${span}…`);
        const res = await fetch("/api/import/orders", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ platform, firm, filename: file.name, orders: batch }),
        });
        const body = (await res.json()) as Partial<Totals> & { error?: string };
        if (!res.ok || body.error) throw new Error(body.error || "Import failed");
        running.imported += body.imported ?? 0;
        running.already += body.already ?? 0;
        running.returns += body.returns ?? 0;
        running.cancelled += body.cancelled ?? 0;
        setTotals({ ...running });
      }

      setTotals({ ...running });
      setNote(`Done${span}. ${parsed.rows.toLocaleString("en-IN")} rows read, ${parsed.orders.length.toLocaleString("en-IN")} orders in the file.`);
    } catch (e) {
      setProblem(e instanceof Error ? e.message : "Import failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-3">
      <p className="text-[13px] leading-relaxed text-ink-600">
        For a month that came before the dated Drive folders, and to pick up returns and cancellations
        that a shipping label cannot show. An order already in the database is left as it is — only the
        ones that are missing get added.
      </p>

      <div className="flex flex-wrap items-end gap-2">
        <label className="block">
          <span className="mb-1 block text-xs font-medium text-ink-600">Marketplace</span>
          <Select value={platform} onChange={(e) => changePlatform(e.target.value as OrderFilePlatform)}
            disabled={busy} className="h-9 w-40 text-[13px]">
            <option value="Meesho">Meesho</option>
            <option value="Flipkart">Flipkart</option>
            <option value="Amazon">Amazon</option>
          </Select>
        </label>
        <label className="block">
          <span className="mb-1 block text-xs font-medium text-ink-600">Firm</span>
          <Select value={firm} onChange={(e) => setFirm(e.target.value)} disabled={busy} className="h-9 w-full sm:w-64 text-[13px]">
            {firms.map((f) => <option key={f} value={f}>{f}</option>)}
          </Select>
        </label>
        <label className="relative">
          <input
            type="file"
            accept=".csv,.xls,.xlsx,text/csv"
            disabled={busy}
            className="absolute inset-0 h-full w-full cursor-pointer opacity-0 disabled:cursor-not-allowed"
            onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void run(f); }}
          />
          <Button variant="primary" disabled={busy} className="pointer-events-none">
            <FileSpreadsheet className="h-4 w-4" strokeWidth={1.75} />
            {busy ? "Importing…" : "Choose order report"}
          </Button>
        </label>
      </div>

      {note ? <p className="text-[13px] text-ink-700">{note}</p> : null}

      {problem ? (
        <div className="flex items-start gap-2 rounded-card bg-danger-bg px-3 py-2 text-[13px] text-danger">
          <CircleAlert className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.75} />
          <span>{problem}</span>
        </div>
      ) : null}

      {totals ? (
        <div className="flex items-start gap-2 rounded-card bg-ok-bg px-3 py-2 text-[13px] text-ok">
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.75} />
          <span>
            {totals.imported.toLocaleString("en-IN")} added, {totals.already.toLocaleString("en-IN")} already there
            {totals.returns ? `, ${totals.returns.toLocaleString("en-IN")} marked returned` : ""}
            {totals.cancelled ? `, ${totals.cancelled.toLocaleString("en-IN")} marked cancelled` : ""}.
          </span>
        </div>
      ) : null}

      <p className="text-xs text-ink-500">
        Meesho: the seller-panel order report. Flipkart: the Orders sheet of the seller order report —
        it carries no prices, so amounts stay empty rather than being guessed. Amazon: the All Orders
        export. A .csv or .xlsx both work.
      </p>
    </div>
  );
}
