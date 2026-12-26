"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2, CircleAlert, FileSpreadsheet, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/input";
import { parseCatalogGrid, type CatalogRow } from "@/lib/meesho-catalog-csv";
import { MEESHO_FIRMS } from "@/lib/firms";

const FIRMS: readonly string[] = MEESHO_FIRMS;
const BATCH = 400;

/**
 * Loading the catalog export from the Meesho supplier panel.
 *
 * The file is read here in the browser and sent to the server in batches, the
 * same way a monthly order report is, because a full catalog is larger than
 * one request may carry. Nothing is written until the counts have been shown
 * and accepted: an export for the wrong seller account would otherwise move
 * hundreds of SKUs under the wrong firm before anyone could see it.
 */
export function CatalogImport({ firms }: { firms: string[] }) {
  const router = useRouter();
  const choices = firms.length ? firms : FIRMS;
  const [firm, setFirm] = useState(choices[0] ?? "");
  const [file, setFile] = useState<string | null>(null);
  const [rows, setRows] = useState<CatalogRow[] | null>(null);
  const [headers, setHeaders] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);

  const counts = (rows ?? []).reduce<Record<string, number>>((a, r) => {
    const k = r.catalog_status ?? "No status";
    a[k] = (a[k] ?? 0) + 1;
    return a;
  }, {});
  const catalogs = new Set((rows ?? []).map((r) => r.catalog_id).filter(Boolean)).size;

  async function read(f: File) {
    setProblem(null); setNote(null); setRows(null); setFile(f.name);
    try {
      const { read: readBook, utils } = await import("xlsx");
      const book = readBook(await f.arrayBuffer(), { type: "array" });
      const sheet = book.Sheets[book.SheetNames[0]!]!;

      // Meesho's inventory file declares its range as A3:K128, leaving the two
      // heading rows outside it. A reader that trusts that range sees the
      // first product as the headings. The range is rebuilt from the cells
      // that are actually there.
      let min = { r: Infinity, c: Infinity };
      let max = { r: -1, c: -1 };
      for (const key of Object.keys(sheet)) {
        if (key.startsWith("!")) continue;
        const { r, c } = utils.decode_cell(key);
        if (r < min.r) min.r = r;
        if (c < min.c) min.c = c;
        if (r > max.r) max.r = r;
        if (c > max.c) max.c = c;
      }
      if (max.r >= 0) {
        sheet["!ref"] = utils.encode_range({ s: { r: min.r, c: min.c }, e: { r: max.r, c: max.c } });
      }

      const grid = utils.sheet_to_json<unknown[]>(sheet, { header: 1, blankrows: false, defval: null });
      const parsed = parseCatalogGrid(grid);
      setHeaders(parsed.headers);
      if (parsed.missing.length) {
        setProblem(
          `This file has no ${parsed.missing.join(" and ")} column. Headings found: ${parsed.headers.slice(0, 12).join(", ") || "none"}`,
        );
        return;
      }
      if (!parsed.rows.length) { setProblem("No catalog rows in this file."); return; }
      setRows(parsed.rows);
    } catch (e) {
      setProblem(e instanceof Error ? e.message : "That file could not be read.");
    }
  }

  async function save() {
    if (!rows) return;
    setBusy(true); setProblem(null); setNote(null);
    let saved = 0; let kept = 0;
    try {
      for (let i = 0; i < rows.length; i += BATCH) {
        const res = await fetch("/api/import/meesho-catalog", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ firm, rows: rows.slice(i, i + BATCH) }),
        });
        const out = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(out.error ?? "The server refused that batch.");
        saved += out.saved ?? 0; kept += out.kept ?? 0;
      }
      setNote(
        `${saved.toLocaleString("en-IN")} SKUs updated for ${firm}`
        + (kept ? `, ${kept} left as you set them by hand` : ""),
      );
      setRows(null); setFile(null);
      router.refresh();
    } catch (e) {
      setProblem(e instanceof Error ? e.message : "The import did not finish.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <Select value={firm} onChange={(e) => setFirm(e.target.value)} className="h-8 w-48 text-[13px]">
          {choices.map((f) => <option key={f} value={f}>{f}</option>)}
        </Select>

        <label className="inline-flex cursor-pointer items-center gap-2 rounded-input border border-ink-200 bg-white px-3 py-1.5 text-[13px] text-ink-700 hover:border-ink-300">
          <Upload className="h-4 w-4" strokeWidth={1.75} />
          {file ?? "Choose catalog export"}
          <input
            type="file" accept=".xlsx,.xls,.csv" className="hidden" disabled={busy}
            onChange={(e) => { const f = e.target.files?.[0]; if (f) void read(f); e.target.value = ""; }}
          />
        </label>

        {rows ? (
          <Button onClick={() => void save()} disabled={busy}>
            {busy ? "Saving…" : `Import ${rows.length.toLocaleString("en-IN")} SKUs`}
          </Button>
        ) : null}
      </div>

      {rows ? (
        <div className="rounded-card border border-ink-200 bg-paper px-3 py-2 text-[12px] text-ink-600">
          <span className="inline-flex items-center gap-1.5 font-medium text-ink-900">
            <FileSpreadsheet className="h-4 w-4" strokeWidth={1.75} />
            {catalogs.toLocaleString("en-IN")} catalogs · {rows.length.toLocaleString("en-IN")} SKUs
          </span>
          <span className="ml-2">
            {Object.entries(counts).sort((a, b) => b[1] - a[1])
              .map(([k, n]) => `${k} ${n}`).join("  ·  ")}
          </span>
          <div className="mt-1 text-ink-400">
            Going in under <strong className="text-ink-600">{firm}</strong>. Check that is the right seller
            account before importing &mdash; {headers.length} columns were read from the file.
          </div>
        </div>
      ) : null}

      {problem ? (
        <p className="flex items-start gap-2 text-[12px] text-danger">
          <CircleAlert className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.75} />{problem}
        </p>
      ) : null}
      {note ? (
        <p className="flex items-start gap-2 text-[12px] text-ok">
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.75} />{note}
        </p>
      ) : null}
    </div>
  );
}
