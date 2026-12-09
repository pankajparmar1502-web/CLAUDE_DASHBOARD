import { NextResponse } from "next/server";
import { getStaff } from "@/lib/auth";
import { db } from "@/lib/db-facade";
import { readConnection } from "@/lib/google";
import { scannedFrom, skuGallery } from "@/lib/listing-images.server";
import { compareImages, type RegisteredImage } from "@/lib/listing-images";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

const notConnected = () => NextResponse.json(
  { error: "Google Drive is not connected yet. Open Settings and press Connect Google Drive." },
  { status: 400 },
);

/** The photos Drive holds for one SKU, read live. Nothing is cached or copied. */
export async function GET(request: Request) {
  const staff = await getStaff();
  if (!staff?.role) return NextResponse.json({ error: "Staff access required." }, { status: 403 });

  const sku = new URL(request.url).searchParams.get("sku")?.trim();
  if (!sku) return NextResponse.json({ error: "Which SKU?" }, { status: 400 });

  const connection = await readConnection();
  if (!connection?.refresh_token) return notConnected();

  try {
    return NextResponse.json({ ok: true, gallery: await skuGallery(sku) });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Could not read Drive" }, { status: 502 });
  }
}

/**
 * Bring the register in line with Drive for one SKU, so the photo counts on
 * the SKUs screen are right. A photo that has gone from Drive is marked
 * missing rather than deleted, and the Drive file itself is never touched.
 */
export async function POST(request: Request) {
  const staff = await getStaff();
  if (!staff?.role) return NextResponse.json({ error: "Staff access required." }, { status: 403 });

  const body = (await request.json().catch(() => null)) as { sku?: string } | null;
  const sku = body?.sku?.trim();
  if (!sku) return NextResponse.json({ error: "Which SKU?" }, { status: 400 });

  const connection = await readConnection();
  if (!connection?.refresh_token) return notConnected();

  const d = db();
  try {
    const gallery = await skuGallery(sku);
    const scanned = scannedFrom(sku, gallery);

    const { data: registered } = await d.from("listing_images")
      .select<RegisteredImage[]>("drive_file_id, firm, catalog, folder_id, name, modified_time, status")
      .eq("sku", sku);

    // A firm folder that could not be read is excluded, so a passing Drive
    // error never marks that firm's photos missing. Here every firm was read.
    const { insert, update, missing, items, counts } = compareImages(registered ?? [], scanned, new Set());
    const now = new Date().toISOString();

    const rows = [...insert, ...update].map((f) => ({
      sku, drive_file_id: f.id, firm: f.firm, catalog: f.catalog, folder_id: f.folderId,
      name: f.name, mime_type: f.mimeType, modified_time: f.modifiedTime,
      status: "active", last_seen_at: now,
    }));
    for (let i = 0; i < rows.length; i += 100) {
      const { error } = await d.from("listing_images").upsert(rows.slice(i, i + 100), { onConflict: "drive_file_id" });
      if (error) throw new Error(error.message);
    }

    if (missing.length) {
      const ids = missing.map((m) => m.drive_file_id);
      for (let i = 0; i < ids.length; i += 100) {
        const { error } = await d.from("listing_images")
          .update({ status: "missing" }).in("drive_file_id", ids.slice(i, i + 100));
        if (error) throw new Error(error.message);
      }
    }

    return NextResponse.json({ ok: true, counts, items: items.slice(0, 50), withoutFolder: gallery.withoutFolder });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Sync failed" }, { status: 502 });
  }
}
