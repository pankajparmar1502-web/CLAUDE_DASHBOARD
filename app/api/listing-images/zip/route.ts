import { NextResponse } from "next/server";
import { zipSync } from "fflate";
import { getStaff } from "@/lib/auth";
import { downloadFile, readConnection } from "@/lib/google";
import { safeImageName } from "@/lib/listing-images";
import { skuGallery as readGallery } from "@/lib/listing-images.server";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

const MAX_FILES = 60;

/**
 * One catalog's photos as a ZIP, ready to upload to a marketplace: that
 * catalog's own photos first, then the shared ones. Built on the fly from
 * Drive, so nothing is stored here.
 */
export async function GET(request: Request) {
  const staff = await getStaff();
  if (!staff?.role) return NextResponse.json({ error: "Staff access required." }, { status: 403 });

  const url = new URL(request.url);
  const sku = url.searchParams.get("sku")?.trim();
  const firm = url.searchParams.get("firm")?.trim();
  const catalog = url.searchParams.get("catalog")?.trim();
  if (!sku || !firm || !catalog) return NextResponse.json({ error: "Which SKU, firm and catalog?" }, { status: 400 });

  const connection = await readConnection();
  if (!connection?.refresh_token) {
    return NextResponse.json({ error: "Google Drive is not connected yet." }, { status: 400 });
  }

  try {
    const gallery = await readGallery(sku);
    const set = gallery.sets.find((s) => s.firm === firm && s.name === catalog);
    if (!set) return NextResponse.json({ error: "That catalog has no folder in Drive." }, { status: 404 });

    const wanted = [...set.images, ...gallery.common].slice(0, MAX_FILES);
    if (!wanted.length) return NextResponse.json({ error: "There are no photos in that catalog yet." }, { status: 404 });

    const files: Record<string, Uint8Array> = {};
    let n = 1;
    for (const image of wanted) {
      const bytes = new Uint8Array(await downloadFile(image.id));
      // The order is the upload order, so the main photo stays first.
      files[`${String(n).padStart(2, "0")}-${safeImageName(image.name)}`] = bytes;
      n++;
    }

    const zip = zipSync(files, { level: 0 }); // photos are already compressed
    const name = `${sku}-${firm}-${catalog}`.replace(/[^A-Za-z0-9 ._-]/g, "-");
    return new NextResponse(new Uint8Array(zip), {
      headers: {
        "content-type": "application/zip",
        "content-disposition": `attachment; filename="${name}.zip"`,
      },
    });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Could not build the ZIP" }, { status: 502 });
  }
}
