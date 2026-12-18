import { NextResponse } from "next/server";
import { getStaff } from "@/lib/auth";
import { db } from "@/lib/db-facade";
import { readAll } from "@/lib/orders";
import { readConnection } from "@/lib/google";
import { scanAllImages } from "@/lib/listing-images.server";
import { compareImages, skuKey, type RegisteredImage, type ScannedImage } from "@/lib/listing-images";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

type Row = RegisteredImage & { sku: string };

/**
 * Bring the photo register in line with Drive for every SKU at once, so the
 * photo counts on the SKUs screen are right after photos are dropped into
 * Drive. Read-only as far as Drive is concerned: the connection holds
 * drive.readonly, so nothing here can change or delete a file there.
 *
 * A photo that has gone from Drive is marked missing rather than deleted, and
 * a firm whose folders could not be read this run is left untouched.
 */
export async function POST() {
  const staff = await getStaff();
  if (!staff?.role) return NextResponse.json({ error: "Staff access required." }, { status: 403 });

  const connection = await readConnection();
  if (!connection?.refresh_token) {
    return NextResponse.json(
      { error: "Google Drive is not connected yet. Open Settings and press Connect Google Drive." },
      { status: 400 },
    );
  }

  const d = db();
  const startedAt = new Date();
  const run = await d.from("listing_image_syncs")
    .insert({ sku: "(all SKUs)", status: "running", started_by_email: staff.email ?? null, started_at: startedAt.toISOString() })
    .select<{ id: string }>("id")
    .single();
  const runId = run.data?.id ?? null;

  const finish = async (fields: Record<string, unknown>) => {
    if (!runId) return;
    await d.from("listing_image_syncs").update({
      ...fields,
      finished_at: new Date().toISOString(),
      duration_ms: Date.now() - startedAt.getTime(),
    }).eq("id", runId);
  };

  try {
    const scan = await scanAllImages();

    // The register is keyed on the Master SKU code, so a Drive folder counts
    // only when its name matches one — spacing and case ignored. Folders that
    // match nothing are reported back rather than registered under a name the
    // rest of the dashboard has never heard of.
    const masters = await readAll<{ code: string }>((a, b) =>
      d.from("master_skus").select<{ code: string }[]>("code").order("code").range(a, b));
    const byKey = new Map(masters.map((m) => [skuKey(m.code), m.code]));

    const bySku = new Map<string, ScannedImage[]>();
    const unknownFolders = new Set<string>();
    for (const file of scan.scanned) {
      const code = byKey.get(skuKey(file.sku));
      if (!code) { unknownFolders.add(file.sku); continue; }
      const list = bySku.get(code) ?? [];
      list.push({ ...file, sku: code });
      bySku.set(code, list);
    }

    const registered = await readAll<Row>((a, b) => d.from("listing_images")
      .select<Row[]>("sku, drive_file_id, firm, catalog, folder_id, name, modified_time, status").order("drive_file_id").range(a, b));
    const registeredBySku = new Map<string, Row[]>();
    for (const row of registered) {
      const list = registeredBySku.get(row.sku) ?? [];
      list.push(row);
      registeredBySku.set(row.sku, list);
    }

    const now = new Date().toISOString();
    const upserts: Record<string, unknown>[] = [];
    const missingIds: string[] = [];
    let added = 0, updated = 0, unchanged = 0, missing = 0, skusTouched = 0;

    for (const sku of new Set([...bySku.keys(), ...registeredBySku.keys()])) {
      const result = compareImages(registeredBySku.get(sku) ?? [], bySku.get(sku) ?? [], scan.unreadFirms);
      added += result.counts.added;
      updated += result.counts.updated;
      unchanged += result.counts.unchanged;
      missing += result.counts.missing;
      if (result.counts.added || result.counts.updated || result.missing.length) skusTouched += 1;
      for (const f of [...result.insert, ...result.update]) {
        upserts.push({
          sku, drive_file_id: f.id, firm: f.firm, catalog: f.catalog, folder_id: f.folderId,
          name: f.name, mime_type: f.mimeType, modified_time: f.modifiedTime,
          status: "active", last_seen_at: now,
        });
      }
      for (const row of result.missing) missingIds.push(row.drive_file_id);
    }

    for (let i = 0; i < upserts.length; i += 100) {
      const { error } = await d.from("listing_images").upsert(upserts.slice(i, i + 100), { onConflict: "drive_file_id" });
      if (error) throw new Error(error.message);
    }
    for (let i = 0; i < missingIds.length; i += 100) {
      const { error } = await d.from("listing_images")
        .update({ status: "missing" }).in("drive_file_id", missingIds.slice(i, i + 100));
      if (error) throw new Error(error.message);
    }

    await finish({
      status: "success", new_count: added, updated_count: updated,
      unchanged_count: unchanged, missing_count: missing, api_requests: scan.requests,
    });

    return NextResponse.json({
      ok: true,
      counts: { added, updated, unchanged, missing },
      skus: skusTouched,
      folders: scan.skuFolders,
      firms: scan.firms,
      unreadFirms: [...scan.unreadFirms],
      unknownFolders: [...unknownFolders].sort().slice(0, 25),
      unknownFolderCount: unknownFolders.size,
      requests: scan.requests,
    });
  } catch (e) {
    const message = e instanceof Error ? e.message : "Sync failed";
    await finish({ status: "failed", error: message });
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
