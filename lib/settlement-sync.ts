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
 * The key that decides whether two rows are the same payment.
 *
 * A sale and the refund that later reverses it share an order item id, a
 * payment date and a SKU, so the occurrence number matters: 166 of one
 * month's 987 Flipkart rows are such a pair, and without it every refund
 * would be mistaken for a copy of its sale and thrown away. The settled
 * amount tells those two apart on its own, but the number still guards the
 * rare case of two identical charges on one order in one file.
 *
 * The firm is deliberately not in the key. It is read from the file's name,
 * so the same statement saved twice - once as "Vrikshaa_Flipkart_1.xlsx" and
 * once under the raw name Flipkart gives it - was landing under two different
 * firms and counting twice. The order reference already says whose payment it
 * is; the file name is only a label.
 *
 * The number is counted per file, so the same logical row gets the same key
 * whichever file it arrives in, and the database's unique index does the rest -
 * across files and across runs, not merely within one batch. A month's roll-up
 * and the daily statements inside it therefore collapse onto each other, while
 * the rows only one of them holds are kept.
 */
export function withKeys(rows: Row[]): (Row & { dedupe_key: string })[] {
  const seen = new Map<string, number>();
  return rows.map((r) => {
    const base = keyBase(r);
    const n = seen.get(base) ?? 0;
    seen.set(base, n + 1);
    return { ...r, dedupe_key: `${base}|${n}` };
  });
}

/** Everything but the occurrence number. Kept apart so the backfill can match it. */
const keyBase = (r: Row) => [
  r.platform, r.kind, r.ref ?? "", r.payment_date ?? "", r.sku ?? "",
  Number(r.settlement ?? 0).toFixed(2),
].join("|");

const toInsert = (r: Row & { dedupe_key: string }) => ({
  dedupe_key: r.dedupe_key,
  drive_file_id: r.drive_file_id, platform: r.platform, firm: r.firm, kind: r.kind,
  payment_date: r.payment_date, ref: r.ref, sku: r.sku, status: r.status,
  return_type: r.return_type, quantity: r.quantity,
  dead_weight: r.dead_weight, volumetric_weight: r.volumetric_weight,
  shipping_zone: r.shipping_zone, sub_category: r.sub_category, order_id: r.order_id,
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

  const { data: recorded } = await admin.from("settlement_files")
    .select<{ drive_file_id: string; modified_time: string | null; parser_version: number }[]>(
      "drive_file_id, modified_time, parser_version");
  const seen = new Map<string, { modified_time: string | null; parser_version: number }>();
  for (const d of recorded ?? []) seen.set(d.drive_file_id, d);

  /*
   * A file is read again when Drive says it changed, and once more for the
   * parser upgrade, so the whole history is corrected rather than only what
   * arrives from today on.
   *
   * The marker is kept on the file, never inferred from its rows: a file whose
   * every row turns out to be a copy of another file's keeps no rows of its
   * own, and would otherwise look unread for ever and be fetched on every run.
   */
  const todo = files.filter((f) => {
    const prior = seen.get(f.id);
    if (!prior || prior.parser_version < PARSER_VERSION) return true;
    return (prior.modified_time ?? "") !== (f.modifiedTime ?? "");
  });

  const batch = todo.slice(0, budget);
  const outcomes: FileOutcome[] = [];
  const rows: Row[] = [];
  let failed = 0;

  for (const f of batch) {
    const platform = platformOf(f.path, /meesho|[-_]ms\b|\.zip$/i.test(f.name) ? "Meesho" : "Flipkart");
    const firm = firmForFile(f.name, f.path) ?? "Unknown firm";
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
        parser_version: PARSER_VERSION, synced_at: new Date().toISOString(),
      }), { onConflict: "drive_file_id" });
    }
  }

  const fileOf = (o: FileOutcome) => batch.find((x) => x.name === o.file && pathOf(x) === o.path);
  const parsedFiles = outcomes.filter((o) => !o.error);

  /*
   * The file's own row is written before any of its lines.
   *
   * A line points at its file, so a file Drive holds but the database has not
   * seen yet - and on a first run that is every one of them - would have its
   * lines refused outright.
   *
   * It is deliberately not marked as read yet. If the run is cut short between
   * here and the end, the file is picked up again next time rather than left
   * marked done with its old lines already cleared and its new ones never
   * written. The mark and the count are set together once the lines are in.
   */
  for (const o of parsedFiles) {
    const f = fileOf(o);
    if (!f) continue;
    await admin.from("settlement_files").upsert(payload({
      drive_file_id: f.id, file_name: f.name, drive_path: o.path, platform: o.platform, firm: o.firm,
      modified_time: f.modifiedTime, status: "PROCESSED", error: null, line_count: 0,
      parser_version: 1, synced_at: new Date().toISOString(),
    }), { onConflict: "drive_file_id" });
  }

  // Every row this file produced before goes, whichever parser wrote it, so a
  // re-read replaces rather than doubles. Only files that parsed cleanly are
  // cleared: a file that failed keeps what it had rather than losing it.
  for (const o of parsedFiles) {
    const f = fileOf(o);
    if (f) await admin.from("settlement_lines").delete().eq("drive_file_id", f.id);
  }

  // The unique index on dedupe_key catches a copy that arrived in another file
  // or in an earlier run; the later read wins, so a corrected figure replaces
  // an earlier one instead of sitting beside it.
  const keyed = withKeys(rows);
  let dropped = 0;
  for (let i = 0; i < keyed.length; i += 500) {
    const slice = keyed.slice(i, i + 500).map(toInsert);
    const { data, error } = await admin.from("settlement_lines")
      .upsert<{ dedupe_key: string }[]>(slice, { onConflict: "dedupe_key" }).select("dedupe_key");
    if (error) throw new Error(error.message);
    dropped += slice.length - (data?.length ?? slice.length);
  }

  const kept = new Map<string, number>();
  for (const r of keyed) kept.set(r.drive_file_id, (kept.get(r.drive_file_id) ?? 0) + 1);

  for (const o of parsedFiles) {
    const f = fileOf(o);
    if (!f) continue;
    const count = kept.get(f.id) ?? 0;
    o.skipped = o.lines - count;
    o.lines = count;
    // Read, counted, and only now marked done.
    await admin.from("settlement_files")
      .update(payload({ line_count: count, parser_version: PARSER_VERSION }))
      .eq("drive_file_id", f.id);
  }

  return {
    files: batch.length, lines: keyed.length, duplicates: dropped, failed,
    remaining: Math.max(0, todo.length - batch.length), outcomes,
  };
}
