// The ingestion engine. Reads label PDFs out of Drive, parses them, and writes
// orders, parcel labels and extraction issues, then rescores risk.
//
// Two rules shape everything here:
//   * the dispatch date comes from the Drive folder path, never from a date
//     printed on the label;
//   * a reading that is too incomplete to trust is recorded as an extraction
//     issue for a human to look at, rather than written in as if it were sound.
import { createHash } from "node:crypto";
import { extractText, getDocumentProxy } from "unpdf";
import { db, type Db, type Row } from "./db-facade";
import { parsePages, scoreExtraction, sellerGstin, type ParsedOrder } from "./parser";
import { firmForGstin, firmOf, isRetiredSeller } from "./firms";
import { listDrivePdfs, platformOf, yearMonthOf } from "./drive";
import { downloadFile } from "./google";
import { ocrPdf, OcrError } from "./ocr";
import { addressKey, mergeRules, normAddress, normName, scoreOrders, type ScoreOrder } from "./risk";
import { dispatchDateFromPath } from "./ist";

export const PROVENANCE_REVISION = 2;

export type FileMeta = {
  source: "drive" | "upload";
  filename: string;
  drive_file_id?: string;
  drive_path?: string[];
  uploaded_by?: string;
};

export type FileResult = { status: "PROCESSED" | "FAILED" | "IGNORED" | "DUPLICATE"; orders: number; error?: string };

/** A dated path wins over an undated one; a same-or-later date may refresh. */
/**
 * Whether a newly seen file should become the order's dispatch provenance.
 *
 * The earliest folder wins. A label that is reprinted days later turns up in a
 * second dated folder, and taking the later one moved the order off the day it
 * actually went out: the first day lost a parcel and the reprint day gained
 * one. 261 orders had drifted this way, every one of them onto the later date.
 * The parcel-label table already keeps the earliest folder, so this keeps the
 * two in step.
 */
function shouldRefreshProvenance(existingPath: string | null, incomingPath: string | null): boolean {
  const previous = dispatchDateFromPath(existingPath);
  const next = dispatchDateFromPath(incomingPath);
  return next ? !previous || next < previous : !previous;
}

/** Every distinct tracking label on the file, kept before order-number de-duplication. */
function parcelLabels(orders: ParsedOrder[], sourceId: string, path: string | null): Row[] {
  return orders
    .filter((o) => o.awb?.trim())
    .map((o) => ({
      source_file_id: sourceId,
      order_number: o.order_number,
      awb: (o.awb ?? "").replace(/\s+/g, "").toUpperCase(),
      platform: o.marketplace,
      firm: firmForGstin(sellerGstin(o.raw_pdf_text)) ?? firmOf(o.raw_pdf_text),
      sku: o.sku,
      customer_name: o.customer_name,
      page_number: o.page_number,
      drive_path: path,
    }));
}

type ExistingOrder = {
  id: string; order_number: string; seen_count: number; drive_path: string | null;
  firm: string | null; seller_gstin: string | null;
};

export async function processPdf(bytes: Uint8Array, meta: FileMeta, runId: string): Promise<FileResult> {
  const d = db();
  const hash = createHash("sha256").update(bytes).digest("hex");
  const path = meta.drive_path ?? [];
  const fullPath = path.length ? [...path, meta.filename].join(" / ") : null;

  const base: Row = {
    source: meta.source, filename: meta.filename, file_hash: hash, run_id: runId,
    uploaded_by: meta.uploaded_by ?? null,
    drive_file_id: meta.drive_file_id ?? null,
    drive_path: path.length ? path.join(" / ") : null,
  };

  // An uploaded PDF that has already been through is not processed twice; a
  // Drive file is always re-read, because its folder may have moved.
  if (meta.source !== "drive") {
    const { data: dup } = await d.from("source_files").select<{ id: string }[]>("id")
      .eq("file_hash", hash).eq("status", "PROCESSED").limit(1);
    if (dup?.length) {
      await d.from("source_files").insert({ ...base, status: "DUPLICATE", error: "This PDF has already been processed", processed_at: new Date().toISOString() });
      return { status: "DUPLICATE", orders: 0 };
    }
  }

  const { data: prior } = meta.drive_file_id
    ? await d.from("source_files").select<{ id: string }>("id").eq("drive_file_id", meta.drive_file_id).limit(1).maybeSingle()
    : { data: null };

  const { data: rec, error: insErr } = prior
    ? await d.from("source_files").update({ ...base, status: "PROCESSING" }).eq("id", prior.id).select("id").single<{ id: string }>()
    : await d.from("source_files").insert({ ...base, status: "PROCESSING" }).select("id").single<{ id: string }>();
  if (insErr || !rec) return { status: "FAILED", orders: 0, error: insErr?.message ?? "Could not record the file" };

  try {
    const pdf = await getDocumentProxy(bytes);
    const { text } = await extractText(pdf, { mergePages: false });
    const pages = text as string[];
    let { orders: parsed, issues } = parsePages(pages);

    // A scanned PDF has no extractable text at all; that is when AI reading earns its keep.
    const blank = issues.filter((x) => x.reason === "NO_TEXT").length;
    const needAi = pages.length > 0 && (blank / pages.length >= 0.5 || (!parsed.length && issues.length > 0));
    if (needAi) {
      try {
        const read = (await ocrPdf(bytes, meta.filename)).map(scoreExtraction);
        const have = new Set(parsed.map((p) => p.order_number));
        parsed = [...parsed, ...read.filter((o) => !have.has(o.order_number))];
        const covered = new Set(read.map((o) => o.page_number));
        issues = issues
          .filter((x) => !(x.reason === "NO_TEXT" && covered.has(x.page_number)))
          .map((x) => (x.reason === "NO_TEXT" ? { ...x, reason: "Scanned page — AI reading found no order on it" } : x));
      } catch (e) {
        const why = e instanceof OcrError ? e.message : String(e);
        issues = issues.map((x) => (x.reason === "NO_TEXT" ? { ...x, reason: `Scanned page — AI reading failed: ${why}` } : x));
      }
    } else {
      issues = issues.map((x) => (x.reason === "NO_TEXT" ? { ...x, reason: "This page has no readable text" } : x));
    }

    if (issues.length) {
      await d.from("extraction_issues").insert(issues.map((x) => ({ ...x, source_file_id: rec.id, source_pdf: meta.filename })));
    }

    // Closed seller accounts are never imported again.
    parsed = parsed.filter((p) => !isRetiredSeller(p.raw_pdf_text));

    if (!parsed.length) {
      const status = issues.length ? "FAILED" : "IGNORED";
      await d.from("source_files").update({
        provenance_revision: PROVENANCE_REVISION, status, page_count: pages.length,
        error: issues.length ? "No orders could be read — see Extraction Review" : "No order labels were recognised in this PDF",
        processed_at: new Date().toISOString(),
      }).eq("id", rec.id);
      return { status, orders: 0, error: issues[0]?.reason ?? "No orders found" };
    }

    // Parcel labels first: the same order number on two labels is two parcels.
    const labels = parcelLabels(parsed, rec.id, fullPath);
    if (labels.length) {
      const awbs = [...new Set(labels.map((l) => String(l.awb)))];
      const { error } = await d.from("order_parcel_labels").delete()
        .eq("source_file_id", rec.id).not("awb", "in", `(${awbs.join(",")})`);
      if (error) throw new Error(error.message);
    }
    for (let i = 0; i < labels.length; i += 200) {
      // One parcel is one tracking number, whichever file the label arrived in.
      // The first reading wins, so a label reprinted the next morning - or the
      // same PDF saved in two folders - keeps the day it actually went out.
      const { error } = await d.from("order_parcel_labels")
        .upsert(labels.slice(i, i + 200), { onConflict: "order_number,awb", ignoreDuplicates: true });
      if (error) throw new Error(error.message);
    }

    // Within one file, keep the most complete reading of each order.
    const uniq = new Map<string, ParsedOrder>();
    for (const p of parsed) {
      const cur = uniq.get(p.order_number);
      if (!cur || p.extraction_confidence > cur.extraction_confidence) uniq.set(p.order_number, p);
    }

    const nums = [...uniq.keys()];
    const existing = new Map<string, ExistingOrder>();
    for (let i = 0; i < nums.length; i += 200) {
      const { data, error } = await d.from("orders")
        .select<ExistingOrder[]>("id, order_number, seen_count, drive_path, firm, seller_gstin")
        .in("order_number", nums.slice(i, i + 200));
      if (error) throw new Error(error.message);
      data?.forEach((row) => existing.set(row.order_number, row));
    }

    const ym = yearMonthOf(path);
    const fileFirm = firmOf(meta.filename, ...path);
    const readings = [...uniq.values()].map((p) => {
      const gstin = sellerGstin(p.raw_pdf_text);
      return {
        ...p,
        marketplace: platformOf(path, p.marketplace),
        firm: firmForGstin(gstin) ?? firmOf(p.raw_pdf_text) ?? fileFirm,
        seller_gstin: gstin,
        drive_year: ym.year,
        drive_month: ym.month,
        drive_platform: path.length ? platformOf(path, p.marketplace) : null,
        drive_path: fullPath,
        drive_file_id: meta.drive_file_id ?? null,
        name_norm: normName(p.customer_name),
        address_norm: normAddress(p.address_raw),
        address_key: addressKey(p.address_raw, p.pincode),
        source_file_id: rec.id,
        source_pdf: meta.filename,
      };
    });

    const fresh = readings.filter((p) => !existing.has(p.order_number));
    for (let i = 0; i < fresh.length; i += 200) {
      const { error } = await d.from("orders").insert(fresh.slice(i, i + 200) as unknown as Row[]);
      if (error) throw new Error(error.message);
    }

    for (const p of readings) {
      const e = existing.get(p.order_number);
      if (!e) continue;
      const refresh = meta.source === "drive" && shouldRefreshProvenance(e.drive_path, p.drive_path)
        ? {
            drive_path: p.drive_path, drive_year: p.drive_year, drive_month: p.drive_month,
            drive_platform: p.drive_platform, drive_file_id: p.drive_file_id,
            firm: p.firm ?? e.firm ?? null, seller_gstin: p.seller_gstin ?? e.seller_gstin ?? null,
            source_file_id: rec.id, source_pdf: meta.filename,
            ...(p.sku ? { sku: p.sku } : {}),
          }
        : {};
      const { error } = await d.from("orders").update({
        ...refresh,
        seen_count: e.seen_count + (prior ? 0 : 1),
        updated_at: new Date().toISOString(),
      }).eq("id", e.id);
      if (error) throw new Error(error.message);
    }

    await d.from("source_files").update({
      provenance_revision: PROVENANCE_REVISION, status: "PROCESSED", error: null,
      page_count: pages.length, orders_found: uniq.size, processed_at: new Date().toISOString(),
    }).eq("id", rec.id);
    return { status: "PROCESSED", orders: fresh.length };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    await d.from("source_files").update({ status: "FAILED", error: msg.slice(0, 500), processed_at: new Date().toISOString() }).eq("id", rec.id);
    return { status: "FAILED", orders: 0, error: msg };
  }
}

/* ------------------------------------------------------------------ rescoring */

export async function rescore(): Promise<{ red: number; yellow: number; green: number }> {
  const d = db();
  const { data: settings } = await d.from("app_settings").select<{ risk_rules: unknown }>("risk_rules").eq("id", 1).maybeSingle();
  const rules = mergeRules(settings?.risk_rules);
  const since = new Date(Date.now() - rules.windowDays * 86400000).toISOString();

  type Scorable = ScoreOrder & { risk_score: number | null; risk_level: string | null; cluster_id: string | null };
  const rows: Scorable[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await d.from("orders")
      .select<Scorable[]>("id, order_number, awb, payment, name_norm, address_norm, pincode, sku, quantity, seen_count, customer_name, risk_score, risk_level, cluster_id")
      .gte("created_at", since).order("created_at").range(from, from + 999);
    if (error) throw new Error(error.message);
    rows.push(...(data ?? []));
    if (!data || data.length < 1000) break;
  }

  // How many distinct tracking numbers each order number carries. One order on
  // two tracking numbers is either a split parcel or a second dispatch, and the
  // scorer flags it either way.
  const parcelCount = new Map<string, Set<string>>();
  // What those parcels hold. A marketplace order id covers the whole cart, so
  // two parcels of different items are one order sent in two boxes, while two
  // parcels of the same item from the same seller are a repeat worth flagging.
  const parcelVariants = new Map<string, Set<string>>();

  for (let from = 0; ; from += 1000) {
    const { data, error } = await d.from("order_parcel_labels")
      .select<{ order_number: string; awb: string; sku: string | null; firm: string | null }[]>(
        "order_number, awb, sku, firm")
      .order("order_number").range(from, from + 999);
    if (error) throw new Error(error.message);
    for (const row of data ?? []) {
      const set = parcelCount.get(row.order_number) ?? new Set<string>();
      set.add(row.awb);
      parcelCount.set(row.order_number, set);

      const kinds = parcelVariants.get(row.order_number) ?? new Set<string>();
      kinds.add(`${(row.sku ?? "").trim().toUpperCase()}|${(row.firm ?? "").trim()}`);
      parcelVariants.set(row.order_number, kinds);
    }
    if (!data || data.length < 1000) break;
  }

  const { results, clusters } = scoreOrders(
    rows.map((o) => ({
      ...o,
      parcels: parcelCount.get(o.order_number)?.size ?? 1,
      parcelVariants: parcelVariants.get(o.order_number)?.size ?? 1,
    })),
    rules,
  );
  const byId = new Map(results.map((r) => [r.id, r]));

  const keyToId = new Map<string, string>();
  const keys = [...clusters.keys()];
  if (keys.length) {
    const rowsOut = keys.map((k) => {
      const members = (clusters.get(k) ?? []).flatMap((id) => byId.get(id) ?? []);
      return {
        cluster_key: k,
        order_count: members.length,
        max_score: members.length ? Math.max(...members.map((m) => m.risk_score)) : 0,
        risk_level: members.some((m) => m.risk_level === "RED") ? "RED"
          : members.some((m) => m.risk_level === "YELLOW") ? "YELLOW" : "GREEN",
        summary: members[0]?.risk_reasons[0] ?? null,
        updated_at: new Date().toISOString(),
      };
    });
    for (let i = 0; i < rowsOut.length; i += 500) {
      const { data, error } = await d.from("clusters")
        .upsert(rowsOut.slice(i, i + 500), { onConflict: "cluster_key" })
        .select<{ id: string; cluster_key: string }[]>("id, cluster_key");
      if (error) throw new Error(error.message);
      data?.forEach((row) => keyToId.set(row.cluster_key, row.id));
    }
  }

  const out = results.map((r) => ({
    id: r.id, order_number: r.order_number, risk_score: r.risk_score,
    risk_level: r.risk_level, risk_reasons: r.risk_reasons,
    cluster_id: r.cluster_key ? keyToId.get(r.cluster_key) ?? null : null,
  }));
  for (let i = 0; i < out.length; i += 500) {
    const { error } = await d.from("orders").upsert(out.slice(i, i + 500), { onConflict: "id" });
    if (error) throw new Error(error.message);
  }

  if (keys.length) await d.from("clusters").delete().not("cluster_key", "in", `(${keys.map((k) => `"${k}"`).join(",")})`);
  else await d.from("clusters").delete().neq("cluster_key", "");

  return {
    red: results.filter((r) => r.risk_level === "RED").length,
    yellow: results.filter((r) => r.risk_level === "YELLOW").length,
    green: results.filter((r) => r.risk_level === "GREEN").length,
  };
}

/* ------------------------------------------------------------------ the run */

async function acquireLock(d: Db): Promise<boolean> {
  const until = new Date(Date.now() + 10 * 60000).toISOString();
  const { data: cur } = await d.from("job_locks").select<{ locked_until: string }>("locked_until").eq("name", "analysis").maybeSingle();
  if (cur && new Date(cur.locked_until) > new Date()) return false;
  await d.from("job_locks").upsert({ name: "analysis", locked_until: until }, { onConflict: "name" });
  return true;
}

export type RunTrigger = "scheduled" | "manual" | "upload";

export type RunResult = {
  ok: boolean;
  message?: string;
  status?: string;
  files_found: number;
  files_processed: number;
  files_failed: number;
  files_duplicate: number;
  orders_new: number;
  red: number;
  yellow: number;
  green: number;
  errors: string[];
  driveRemaining: number;
};

const EMPTY = { files_found: 0, files_processed: 0, files_failed: 0, files_duplicate: 0, orders_new: 0 };

export async function runAnalysis(
  trigger: RunTrigger,
  opts: { uploads?: { bytes: Uint8Array; meta: FileMeta }[]; drive?: boolean; driveBudget?: number } = {},
): Promise<RunResult> {
  const d = db();
  const blank = { ...EMPTY, red: 0, yellow: 0, green: 0, errors: [] as string[], driveRemaining: 0 };
  if (!(await acquireLock(d))) {
    return { ok: false, message: "A sync is already running. Give it a few minutes and try again.", ...blank };
  }

  const { data: run } = await d.from("analysis_runs").insert({ trigger }).select("id").single<{ id: string }>();
  const runId = run?.id ?? "";
  const counts = { ...EMPTY };
  const errors: string[] = [];
  const tally = (r: FileResult) => {
    counts.files_found++;
    if (r.status === "PROCESSED") { counts.files_processed++; counts.orders_new += r.orders; }
    else if (r.status === "FAILED") { counts.files_failed++; if (r.error) errors.push(r.error); }
    else if (r.status === "DUPLICATE") counts.files_duplicate++;
  };

  let driveRemaining = 0;
  try {
    for (const u of opts.uploads ?? []) tally(await processPdf(u.bytes, u.meta, runId));

    if (opts.drive ?? trigger !== "upload") {
      try {
        const { data: s } = await d.from("app_settings").select<{ drive_root_folder: string | null }>("drive_root_folder").eq("id", 1).maybeSingle();
        const files = await listDrivePdfs(s?.drive_root_folder || "ORDER DATA");

        // A file already read from the same folder under the same name is left
        // alone; one that moved is read again so its dispatch date is right.
        const done = new Set<string>();
        const ids = files.map((f) => f.id);
        for (let i = 0; i < ids.length; i += 200) {
          const { data, error } = await d.from("source_files")
            .select<{ drive_file_id: string; drive_path: string | null; filename: string; provenance_revision: number | null }[]>("drive_file_id, drive_path, filename, provenance_revision")
            .in("drive_file_id", ids.slice(i, i + 200))
            .in("status", ["PROCESSED", "DUPLICATE", "IGNORED"]);
          if (error) throw new Error(error.message);
          data?.forEach((row) => {
            const current = files.find((f) => f.id === row.drive_file_id);
            if (current
              && row.provenance_revision === PROVENANCE_REVISION
              && row.drive_path === (current.path.length ? current.path.join(" / ") : null)
              && row.filename === current.name) done.add(current.id);
          });
        }

        // Newest dispatch day first, so a part-finished sync has done the work that matters most.
        const dayOf = (f: (typeof files)[number]) => dispatchDateFromPath([...f.path, f.name].join(" / ")) ?? "";
        const todo = files.filter((f) => !done.has(f.id))
          .sort((a, b) => dayOf(b).localeCompare(dayOf(a)) || a.id.localeCompare(b.id));
        const batch = todo.slice(0, opts.driveBudget ?? 15);
        driveRemaining = todo.length - batch.length;

        for (const f of batch) {
          try {
            const bytes = new Uint8Array(await downloadFile(f.id));
            tally(await processPdf(bytes, { source: "drive", filename: f.name, drive_file_id: f.id, drive_path: f.path }, runId));
          } catch (e) {
            tally({ status: "FAILED", orders: 0, error: `${f.name}: ${e instanceof Error ? e.message : String(e)}` });
          }
        }

        await d.from("app_settings").update({ drive_last_sync_at: new Date().toISOString(), drive_last_error: null }).eq("id", 1);
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        errors.push(`Drive: ${msg}`);
        await d.from("app_settings").update({ drive_last_error: msg.slice(0, 500) }).eq("id", 1);
      }
    }

    const sc = await rescore();
    const finished = new Date().toISOString();
    const status = errors.length ? (counts.files_processed ? "PARTIAL" : "FAILED") : "SUCCESS";
    await d.from("analysis_runs").update({
      ...counts, red_count: sc.red, yellow_count: sc.yellow, green_count: sc.green,
      status, finished_at: finished, error: errors.join(" | ").slice(0, 1000) || null,
    }).eq("id", runId);
    if (status !== "FAILED") await d.from("app_settings").update({ last_analysis_at: finished }).eq("id", 1);

    return { ok: true, status, ...counts, ...sc, errors, driveRemaining };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    await d.from("analysis_runs").update({
      ...counts, status: "FAILED", finished_at: new Date().toISOString(), error: msg.slice(0, 1000),
    }).eq("id", runId);
    return { ok: false, message: msg, ...counts, red: 0, yellow: 0, green: 0, errors: [...errors, msg], driveRemaining };
  } finally {
    await d.from("job_locks").delete().eq("name", "analysis");
  }
}
