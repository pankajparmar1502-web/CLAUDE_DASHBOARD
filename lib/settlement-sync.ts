/**
 * Re-reading the settlement files from Drive.
 *
 * The lines in the database came across from the old app and carry its three
 * faults (see lib/settlement.ts). This walks PAYMENT DATA, reads each file with
 * our own parser and writes the result, replacing only rows this parser wrote
 * before. Rows from the old import stay put until the file that produced them
 * has been read again, so the finance screens never go blank mid-run.
 *
 * Duplicates are handled here rather than left in the data. The same payment
 * reaches Drive twice - once in a daily folder, once in the month's own file -
 * and the two agree to the paisa. Within one firm, platform and payment date, a
 * reference is written once, from whichever file Drive modified most recently.
 */
import { db } from "./db-facade";
import { payload } from "./rows";
import { listDriveSheets, platformOf, type DriveSheet } from "./drive";
import { downloadFile } from "./google";
import { firmForFile } from "./firms";
import { parseSettlementFile, PARSER_VERSION, type ParsedLine } from "./settlement";

export type FileOutcome = {
  file: string; path: string; firm: string; platform: string;
  lines: number; skipped: number; error?: string;
};

export type SyncResult = {
  files: number; lines: number; duplicates: number; failed: number;
  remaining: number; outcomes: FileOutcome[];
};

const pathOf = (f: DriveSheet) => f.path.join(" / ");

/** Payment files only: the Drive root for orders holds label PDFs, not these. */
export async function listSettlementFiles(root: string): Promise<DriveSheet[]> {
  const all = await listDriveSheets(root);
  return all.filter((f) => /\.(xlsx?|zip)$/i.test(f.name));
}

type Row = ParsedLine & { drive_file_id: string; platform: string; firm: string };

/**
 * One reference, one row, per firm, platform, kind and payment date.
 *
 * Returns the rows to keep and how many copies were dropped. The newest file
 * wins, so a correction that arrives in a later file replaces the earlier read
 * rather than sitting beside it.
 */
export function dedupe(rows: Row[], modifiedAt: Map<string, string>): { keep: Row[]; dropped: number } {
  const best = new Map<string, Row>();
  let dropped = 0;
  for (const r of rows) {
    const key = [r.firm, r.platform, r.kind, r.ref ?? "", r.payment_date ?? "", r.sku ?? ""].join("|");
    const seen = best.get(key);
    if (!seen) { best.set(key, r); continue; }
    dropped += 1;
    const a = modifiedAt.get(r.drive_file_id) ?? "";
    const b = modifiedAt.get(seen.drive_file_id) ?? "";
    if (a > b) best.set(key, r);
  }
  return { keep: [...best.values()], dropped };
}

const toInsert = (r: Row) => ({
  drive_file_id: r.drive_file_id, platform: r.platform, firm: r.firm, kind: r.kind,
  payment_date: r.payment_date, ref: r.ref, sku: r.sku, status: r.status,
  sale: r.sale, sale_return: r.sale_return,
  commission: r.commission, fixed_fee: r.fixed_fee, collection_fee: r.collection_fee,
  shipping: r.shipping, return_charges: r.return_charges, ads: r.ads, tax: r.tax,
  recovery: r.recovery, compensation: r.compensation, other: r.other,
  settlement: r.settlement, reported_settlement: r.reported_settlement,
  parser_version: PARSER_VERSION,
});

/**
 * Read up to `budget` files and write what they hold.
 *
 * A budget keeps one request inside the function's time limit; the caller keeps
 * calling while `remaining` is above zero.
 */
export async function syncSettlements(root: string, budget: number): Promise<SyncResult> {
  const admin = db();
  const files = await listSettlementFiles(root);

  const { data: done } = await admin.from("settlement_files")
    .select("drive_file_id, modified_time, status");
  const seen = new Map<string, { modified_time: string | null; status: string }>();
  for (const d of (done ?? []) as { drive_file_id: string; modified_time: string | null; status: string }[]) {
    seen.set(d.drive_file_id, { modified_time: d.modified_time, status: d.status });
  }

  // A file is read again when Drive says it changed, and once more for the
  // parser upgrade, so the whole history is corrected rather than only what
  // arrives from today on.
  const { data: fresh } = await admin.from("settlement_lines")
    .select("drive_file_id").eq("parser_version", PARSER_VERSION).limit(100000);
  const reparsed = new Set((fresh ?? []).map((r) => (r as { drive_file_id: string }).drive_file_id));

  const todo = files.filter((f) => {
    const prior = seen.get(f.id);
    if (!reparsed.has(f.id)) return true;
    return (prior?.modified_time ?? "") !== (f.modifiedTime ?? "");
  });

  const batch = todo.slice(0, budget);
  const outcomes: FileOutcome[] = [];
  const rows: Row[] = [];
  const modifiedAt = new Map<string, string>();
  let failed = 0;

  for (const f of batch) {
    const platform = platformOf(f.path, /meesho|[-_]ms\b|\.zip$/i.test(f.name) ? "Meesho" : "Flipkart");
    const firm = firmForFile(f.name, f.path) ?? "Unknown firm";
    modifiedAt.set(f.id, f.modifiedTime ?? "");
    try {
      const buf = await downloadFile(f.id);
      const parsed = parseSettlementFile(f.name, platform, buf);
      for (const line of parsed) rows.push({ ...line, drive_file_id: f.id, platform, firm });
      outcomes.push({ file: f.name, path: pathOf(f), firm, platform, lines: parsed.length, skipped: 0 });
    } catch (e) {
      failed += 1;
      const error = e instanceof Error ? e.message : String(e);
      outcomes.push({ file: f.name, path: pathOf(f), firm, platform, lines: 0, skipped: 0, error });
      await admin.from("settlement_files").upsert(payload({
        drive_file_id: f.id, file_name: f.name, drive_path: pathOf(f), platform, firm,
        modified_time: f.modifiedTime, status: "FAILED", error, line_count: 0,
        synced_at: new Date().toISOString(),
      }), { onConflict: "drive_file_id" });
    }
  }

  // Everything this parser wrote for these files goes, so a re-read replaces
  // rather than piles up. Rows the old import wrote are left alone until the
  // file they came from has been read again.
  for (const f of batch) {
    await admin.from("settlement_lines").delete()
      .eq("drive_file_id", f.id).eq("parser_version", PARSER_VERSION);
  }

  const { keep, dropped } = dedupe(rows, modifiedAt);
  for (let i = 0; i < keep.length; i += 500) {
    const { error } = await admin.from("settlement_lines").insert(payload(keep.slice(i, i + 500).map(toInsert)));
    if (error) throw new Error(error.message);
  }

  const kept = new Map<string, number>();
  for (const r of keep) kept.set(r.drive_file_id, (kept.get(r.drive_file_id) ?? 0) + 1);

  for (const o of outcomes) {
    if (o.error) continue;
    const f = batch.find((x) => x.name === o.file && pathOf(x) === o.path);
    if (!f) continue;
    const count = kept.get(f.id) ?? 0;
    o.skipped = o.lines - count;
    o.lines = count;
    await admin.from("settlement_files").upsert(payload({
      drive_file_id: f.id, file_name: f.name, drive_path: o.path, platform: o.platform, firm: o.firm,
      modified_time: f.modifiedTime, status: "PROCESSED", error: null, line_count: count,
      synced_at: new Date().toISOString(),
    }), { onConflict: "drive_file_id" });
  }

  return {
    files: batch.length, lines: keep.length, duplicates: dropped, failed,
    remaining: Math.max(0, todo.length - batch.length), outcomes,
  };
}
