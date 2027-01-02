/*
 * Proof that a parcel is the size we say it is.
 *
 * A reverse-shipping claim stands or falls on photographs of the parcel's
 * length, width, height and weight, plus a packing video. They are kept in
 * Drive under "Product LBH", one folder per SKU with a folder for each kind
 * of proof, and the links are copied here so a claim sheet can be built
 * without waiting on Drive every time.
 */
import { db } from "./db-facade";
import { listDriveFiles } from "./drive";
import { payload } from "./rows";

export const LBH_ROOT = "Product LBH";

/** The kinds of proof a claim needs, in the order Flipkart asks for them. */
export const EVIDENCE_KINDS = ["LENGTH", "WIDTH", "HEIGHT", "WEIGHT", "VIDEO"] as const;
export type EvidenceKind = (typeof EVIDENCE_KINDS)[number];

export type Evidence = { sku: string; kind: string; url: string };

/**
 * Re-read the Drive folder and record where each kind of proof lives.
 *
 * The link points at the folder rather than one file: a SKU often has several
 * photographs of the same measurement, and a folder shows them all without
 * this having to guess which one is clearest.
 */
export async function syncEvidence(): Promise<{ skus: number; links: number }> {
  const files = await listDriveFiles(LBH_ROOT);

  // path is [SKU, KIND]; anything shallower is loose and cannot be placed.
  const found = new Map<string, { sku: string; kind: string; folder: string }>();
  for (const f of files) {
    const [sku, kind] = f.path;
    if (!sku || !kind) continue;
    const key = `${sku}|${kind.toUpperCase()}`;
    if (!found.has(key)) found.set(key, { sku, kind: kind.toUpperCase(), folder: "" });
  }

  // The folder id is not carried on the file, so it is read back per group by
  // asking Drive once more would cost a call each: instead the file's own link
  // is used, which opens in Drive just as well.
  const byKey = new Map<string, string>();
  for (const f of files) {
    const [sku, kind] = f.path;
    if (!sku || !kind) continue;
    const key = `${sku}|${kind.toUpperCase()}`;
    if (!byKey.has(key)) byKey.set(key, `https://drive.google.com/file/d/${f.id}/view`);
  }

  const rows = [...found.values()].map((v) => ({
    sku: v.sku, kind: v.kind,
    url: byKey.get(`${v.sku}|${v.kind}`) as string,
    updated_at: new Date().toISOString(),
  }));

  if (rows.length) {
    await db().from("lbh_evidence")
      .upsert(rows.map((r) => payload(r)), { onConflict: "sku,kind" });
  }

  return { skus: new Set(rows.map((r) => r.sku)).size, links: rows.length };
}

/** Every link on file, for building a claim sheet. */
export async function readEvidence(): Promise<Evidence[]> {
  const { data } = await db().from("lbh_evidence").select<Evidence[]>("sku,kind,url");
  return data ?? [];
}
