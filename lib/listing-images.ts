/**
 * Product photos live in Drive, not in this database. The dashboard keeps only
 * a register of which Drive file belongs to which SKU, so a photo is never
 * copied, never duplicated and never deleted by anything here.
 *
 * The layout in Drive:
 *   PRODUCT IMAGE / <firm> / <SKU> /                 → that firm's main set
 *   PRODUCT IMAGE / <firm> / <SKU> / <catalog> /     → one more catalog
 *   PRODUCT IMAGE / COMMON  / <SKU> /                → shared by every firm
 */
export const PRODUCT_IMAGES = {
  rootFolderId: "1SXhpU_kBRVrxdE3KCZz5ia46YW2_VEl2",
  commonFolderId: "1PMl750L9erdVkmauQVaSjwOcVP0Lng7l",
} as const;

export const MAIN_SET = "Main catalog";
export const COMMON_FIRM = "COMMON";
export const COMMON_CATALOG = "Common photos";

/** A Drive folder belongs to a SKU when the names match, case and spacing ignored. */
export const skuKey = (sku: string) => sku.replace(/\s/g, "").toUpperCase();

export type ProductImage = {
  id: string; name: string; mimeType: string;
  thumbnail: string | null; viewUrl: string; common: boolean;
  modifiedTime: string | null; folderId: string;
};

/** A firm's own photos: those directly in its SKU folder, plus one set per subfolder. */
export type ImageSet = { name: string; folderId: string; firm: string; images: ProductImage[] };
export type ImageGallery = { sets: ImageSet[]; common: ProductImage[]; withoutFolder: string[] };

export const imageCount = (gallery: ImageGallery | undefined) =>
  gallery?.sets.reduce((total, set) => total + set.images.length, 0) ?? 0;

/** A catalog's download is its own photos first, then the shared ones. */
export const catalogPhotos = (set: ImageSet, common: ProductImage[]) => [...set.images, ...common];

export function safeImageName(name: string) {
  return name.replace(/[\\/\u0000-\u001f]/g, "_").replace(/^\.+/, "_") || "product-image";
}

export type RegisteredImage = {
  drive_file_id: string; firm: string; catalog: string; folder_id: string;
  name: string; modified_time: string | null; status: string;
};

export type ScannedImage = {
  id: string; name: string; mimeType: string; modifiedTime: string | null;
  sku: string; firm: string; catalog: string; folderId: string;
};

export type SyncChange = "new" | "renamed" | "moved" | "changed" | "restored" | "missing";
export type SyncItem = { id: string; name: string; firm: string; catalog: string; change: SyncChange; detail?: string };
export type SyncCounts = { added: number; updated: number; unchanged: number; missing: number };

const sameTime = (a: string | null, b: string | null) => (a ? Date.parse(a) : 0) === (b ? Date.parse(b) : 0);

/**
 * Pure comparison between what is registered for a SKU and what Drive holds
 * now. The Drive file ID is the identity, so the same file is never registered
 * twice, and nothing is ever deleted — a photo that has gone is marked missing.
 *
 * `unreadFirms` are firms whose folders could not be read in this run. Their
 * registered photos are left exactly as they are, so a passing Drive error
 * never marks a photo missing.
 */
export function compareImages(registered: RegisteredImage[], scanned: ScannedImage[], unreadFirms: ReadonlySet<string>) {
  const known = new Map(registered.map((row) => [row.drive_file_id, row]));
  const seen = new Map<string, ScannedImage>();
  for (const file of scanned) if (!seen.has(file.id)) seen.set(file.id, file);

  const insert: ScannedImage[] = [], update: ScannedImage[] = [], missing: RegisteredImage[] = [], items: SyncItem[] = [];
  let unchanged = 0;

  for (const file of seen.values()) {
    const row = known.get(file.id);
    const base = { id: file.id, name: file.name, firm: file.firm, catalog: file.catalog };
    if (!row) { insert.push(file); items.push({ ...base, change: "new" }); continue; }
    const moved = row.folder_id !== file.folderId || row.firm !== file.firm || row.catalog !== file.catalog;
    const renamed = row.name !== file.name;
    const change: SyncChange | null = moved ? "moved"
      : renamed ? "renamed"
      : row.status !== "active" ? "restored"
      : !sameTime(row.modified_time, file.modifiedTime) ? "changed"
      : null;
    if (!change) { unchanged += 1; continue; }
    update.push(file);
    items.push({
      ...base, change,
      ...(moved ? { detail: `from ${row.firm} / ${row.catalog}` } : renamed ? { detail: `was ${row.name}` } : {}),
    });
  }

  for (const row of registered) {
    if (seen.has(row.drive_file_id) || unreadFirms.has(row.firm)) continue;
    // Already reported missing in an earlier run: still counted, but not written again.
    if (row.status === "active") missing.push(row);
    items.push({ id: row.drive_file_id, name: row.name, firm: row.firm, catalog: row.catalog, change: "missing" });
  }

  const counts: SyncCounts = {
    added: insert.length, updated: update.length, unchanged,
    missing: items.filter((item) => item.change === "missing").length,
  };
  return { insert, update, missing, items, counts };
}
