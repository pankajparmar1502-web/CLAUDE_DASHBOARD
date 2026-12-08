"use client";
import { useRef, useState } from "react";
import { CheckCircle2, CircleAlert, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

type Step = { table: string; columns: string[]; file: string };
type Status = { table: string; total: number; done: number; inserted: number; state: "waiting" | "running" | "done" | "failed" };

const BATCH_BYTES = 600_000;
const COPY_LINE = /^\\copy\s+(\w+)\.(\w+)\s*\(([^)]*)\)\s*FROM\s*'([^']+)'/;

/** Postgres COPY text format: \N is null, and a few characters arrive escaped. */
function unescape(value: string): string {
  if (value.indexOf("\\") === -1) return value;
  let out = "";
  for (let i = 0; i < value.length; i++) {
    if (value[i] === "\\" && i + 1 < value.length) {
      const next = value[i + 1];
      const mapped = next === "n" ? "\n" : next === "t" ? "\t" : next === "r" ? "\r"
        : next === "b" ? "\b" : next === "f" ? "\f" : next === "v" ? "\v"
        : next === "\\" ? "\\" : null;
      if (mapped !== null) { out += mapped; i++; continue; }
    }
    out += value[i];
  }
  return out;
}

function parseLine(line: string, width: number): (string | null)[] {
  const parts = line.split("\t");
  const row: (string | null)[] = new Array(width);
  for (let i = 0; i < width; i++) {
    const raw = parts[i];
    row[i] = raw === undefined || raw === "\\N" ? null : unescape(raw);
  }
  return row;
}

export function Importer() {
  const inputRef = useRef<HTMLInputElement>(null);
  const [statuses, setStatuses] = useState<Status[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [finished, setFinished] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  async function send(table: string, columns: string[], rows: (string | null)[][]): Promise<number> {
    const res = await fetch("/api/import", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ table, columns, rows }),
    });
    const body = (await res.json()) as { inserted?: number; error?: string };
    if (!res.ok || body.error) throw new Error(body.error || `Batch failed (${res.status})`);
    return body.inserted ?? 0;
  }

  async function run(file: File) {
    setBusy(true); setError(null); setFinished(false); setNote("Opening the backup…"); setStatuses([]);
    try {
      const { unzipSync, strFromU8 } = await import("fflate");
      const zip = new Uint8Array(await file.arrayBuffer());

      // The load script lists every table in the order its foreign keys need.
      const planEntry = unzipSync(zip, { filter: (f) => f.name.endsWith("load_data.sql") });
      const planName = Object.keys(planEntry)[0];
      if (!planName) throw new Error("This zip has no load_data.sql - choose the data-load backup.");
      const plan = strFromU8(planEntry[planName]!);

      const steps: Step[] = [];
      for (const line of plan.split("\n")) {
        const m = COPY_LINE.exec(line.trim());
        if (!m) continue;
        const [, schema, table, cols, path] = m;
        if (schema !== "public") continue; // auth rows are loaded separately
        steps.push({ table: table!, columns: cols!.split(",").map((c) => c.trim()), file: path! });
      }
      if (!steps.length) throw new Error("No tables found in load_data.sql.");

      setStatuses(steps.map((s) => ({ table: s.table, total: 0, done: 0, inserted: 0, state: "waiting" })));

      for (let index = 0; index < steps.length; index++) {
        const step = steps[index]!;
        setNote(`Reading ${step.table}…`);
        setStatuses((prev) => prev.map((s, i) => (i === index ? { ...s, state: "running" } : s)));

        // Decompress one table at a time to keep memory steady on a 62 MB backup.
        const base = step.file.split("/").pop()!;
        const entry = unzipSync(zip, { filter: (f) => f.name.endsWith("/" + base) || f.name === base });
        const key = Object.keys(entry)[0];
        if (!key) {
          setStatuses((prev) => prev.map((s, i) => (i === index ? { ...s, state: "done" } : s)));
          continue;
        }
        const lines = strFromU8(entry[key]!).split("\n").filter((l) => l !== "" && l !== "\\.");
        setStatuses((prev) => prev.map((s, i) => (i === index ? { ...s, total: lines.length } : s)));

        let batch: (string | null)[][] = [];
        let bytes = 0;
        let done = 0;
        let inserted = 0;

        const flush = async () => {
          if (!batch.length) return;
          inserted += await send(step.table, step.columns, batch);
          done += batch.length;
          batch = []; bytes = 0;
          setStatuses((prev) => prev.map((s, i) => (i === index ? { ...s, done, inserted } : s)));
          // let the browser paint the progress bar
          await new Promise((r) => setTimeout(r, 0));
        };

        for (const line of lines) {
          batch.push(parseLine(line, step.columns.length));
          bytes += line.length + 16;
          if (bytes >= BATCH_BYTES) await flush();
        }
        await flush();

        setStatuses((prev) => prev.map((s, i) => (i === index ? { ...s, state: "done", done: lines.length } : s)));
      }

      setNote(null);
      setFinished(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : "The import stopped.");
      setStatuses((prev) => prev.map((s) => (s.state === "running" ? { ...s, state: "failed" } : s)));
      setNote(null);
    } finally {
      setBusy(false);
    }
  }

  const totalRows = statuses.reduce((a, s) => a + s.total, 0);
  const doneRows = statuses.reduce((a, s) => a + s.done, 0);
  const insertedRows = statuses.reduce((a, s) => a + s.inserted, 0);
  const pct = totalRows ? Math.round((doneRows / totalRows) * 100) : 0;

  return (
    <div className="space-y-4">
      <input
        ref={inputRef} type="file" accept=".zip" className="hidden"
        onChange={(e) => { const f = e.target.files?.[0]; if (f) void run(f); e.target.value = ""; }}
      />

      <div className="rounded-md border border-dashed border-ink-300 bg-ink-50 px-5 py-8 text-center">
        <Upload className="mx-auto h-6 w-6 text-ink-400" strokeWidth={1.5} />
        <p className="mt-3 text-[13px] text-ink-700">
          Choose <span className="sku">gardenium-data-load.zip</span>
        </p>
        <p className="mt-1 text-xs text-ink-500">
          Your browser reads it and sends the rows in batches. Keep this tab open until it finishes.
        </p>
        <Button variant="primary" className="mt-4" disabled={busy} onClick={() => inputRef.current?.click()}>
          {busy ? "Importing…" : "Choose backup file"}
        </Button>
      </div>

      {note ? <p className="text-[13px] text-ink-600">{note}</p> : null}

      {statuses.length > 0 && (
        <>
          <div>
            <div className="mb-1.5 flex items-center justify-between text-xs text-ink-600">
              <span>{doneRows.toLocaleString("en-IN")} of {totalRows.toLocaleString("en-IN")} rows read</span>
              <span className="tabular">{pct}%</span>
            </div>
            <div className="h-2 w-full overflow-hidden rounded-full bg-ink-200">
              <div className="h-full bg-brand-600 transition-all" style={{ width: `${pct}%` }} />
            </div>
          </div>

          <div className="scrollbar-thin max-h-72 overflow-y-auto rounded-md border border-ink-200">
            <table className="w-full text-[13px]">
              <tbody>
                {statuses.map((s) => (
                  <tr key={s.table} className="border-b border-ink-100 last:border-0">
                    <td className="px-3 py-1.5">
                      <span className={cn("sku", s.state === "waiting" && "text-ink-400")}>{s.table}</span>
                    </td>
                    <td className="px-3 py-1.5 text-right tabular text-ink-600">
                      {s.total ? `${s.done.toLocaleString("en-IN")} / ${s.total.toLocaleString("en-IN")}` : ""}
                    </td>
                    <td className="w-20 px-3 py-1.5 text-right">
                      {s.state === "done" ? <span className="text-ok">done</span>
                        : s.state === "running" ? <span className="text-brand-600">loading</span>
                        : s.state === "failed" ? <span className="text-danger">failed</span>
                        : <span className="text-ink-400">waiting</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      {error ? (
        <div className="flex items-start gap-2 rounded-md bg-danger-bg px-3 py-2 text-[13px] text-danger">
          <CircleAlert className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={2} />
          <span>{error} Nothing was lost &mdash; existing rows are skipped, so you can choose the file again to carry on.</span>
        </div>
      ) : null}

      {finished ? (
        <div className="flex items-start gap-2 rounded-md bg-ok-bg px-3 py-2 text-[13px] text-ok">
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={2} />
          <span>
            Import finished. {insertedRows.toLocaleString("en-IN")} rows added.
            Refresh the page to see the counts, then open the Dashboard.
          </span>
        </div>
      ) : null}
    </div>
  );
}
