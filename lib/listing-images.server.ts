// Reading the product-photo folders out of Drive. Read-only throughout: the
// connection holds drive.readonly, so nothing here can touch a file in Drive.
import { FOLDER_MIME, driveQuery } from "./google";
import { LISTING_FIRMS } from "./firms";
import {
  COMMON_CATALOG, COMMON_FIRM, MAIN_SET, PRODUCT_IMAGES, skuKey,
  type ImageGallery, type ImageSet, type ProductImage, type ScannedImage,
} from "./listing-images";

type DriveFolder = { id: string; name: string; parents?: string[] };
type DriveImage = { id: string; name: string; mimeType: string; thumbnailLink?: string; modifiedTime?: string };

// Drive refuses a very long query, so parents are asked for in groups.
const PARENT_GROUP = 25;
const parentsQuery = (ids: string[]) => `(${ids.map((id) => `'${id}' in parents`).join(" or ")})`;

async function foldersIn(parentIds: string[]): Promise<DriveFolder[]> {
  const found: DriveFolder[] = [];
  for (let start = 0; start < parentIds.length; start += PARENT_GROUP) {
    const group = parentIds.slice(start, start + PARENT_GROUP);
    found.push(...await driveQuery<DriveFolder>(
      `${parentsQuery(group)} and mimeType = '${FOLDER_MIME}' and trashed = false`,
      "id,name,parents",
    ));
  }
  return found;
}

async function imagesIn(folderId: string): Promise<DriveImage[]> {
  const files = await driveQuery<DriveImage>(
    `'${folderId}' in parents and trashed = false and mimeType contains 'image/'`,
    "id,name,mimeType,thumbnailLink,modifiedTime",
  );
  return files.sort((a, b) => a.name.localeCompare(b.name));
}

const toImage = (folderId: string, common: boolean) => (f: DriveImage): ProductImage => ({
  id: f.id, name: f.name, mimeType: f.mimeType,
  thumbnail: f.thumbnailLink ?? null,
  viewUrl: `https://drive.google.com/file/d/${f.id}/view`,
  common, modifiedTime: f.modifiedTime ?? null, folderId,
});

/** The firm folders under PRODUCT IMAGE, excluding COMMON. */
export async function imageFirms(): Promise<{ firm: string; folderId: string }[]> {
  const top = await foldersIn([PRODUCT_IMAGES.rootFolderId]);
  return top
    .filter((f) => f.id !== PRODUCT_IMAGES.commonFolderId)
    .map((f) => ({ firm: f.name.trim(), folderId: f.id }))
    .sort((a, b) => a.firm.localeCompare(b.firm));
}

/**
 * Every photo for one SKU, as the screen shows it: each firm's main set, each
 * extra catalog folder inside it, and the shared COMMON photos once.
 *
 * A firm whose folder holds nothing named after this SKU is listed by name, so
 * staff can see why there are no photos rather than guessing.
 */
export async function skuGallery(sku: string): Promise<ImageGallery> {
  const key = skuKey(sku);
  const firms = await imageFirms();
  const parents = [...firms.map((f) => f.folderId), PRODUCT_IMAGES.commonFolderId];
  const skuFolders = parents.length ? await foldersIn(parents) : [];

  const byParent = new Map<string, DriveFolder>();
  for (const folder of skuFolders) {
    if (skuKey(folder.name) !== key) continue;
    const parent = folder.parents?.find((id) => parents.includes(id));
    if (parent && !byParent.has(parent)) byParent.set(parent, folder);
  }

  const sets: ImageSet[] = [];
  const withoutFolder: string[] = [];

  for (const { firm, folderId } of firms) {
    const own = byParent.get(folderId);
    if (!own) { withoutFolder.push(firm); continue; }
    const main = await imagesIn(own.id);
    sets.push({ name: MAIN_SET, folderId: own.id, firm, images: main.map(toImage(own.id, false)) });
    for (const sub of await foldersIn([own.id])) {
      const images = await imagesIn(sub.id);
      sets.push({ name: sub.name.trim(), folderId: sub.id, firm, images: images.map(toImage(sub.id, false)) });
    }
  }

  const commonFolder = byParent.get(PRODUCT_IMAGES.commonFolderId);
  const common = commonFolder
    ? (await imagesIn(commonFolder.id)).map(toImage(commonFolder.id, true))
    : [];

  // A seller account with no top-level folder in Drive at all is still an
  // account the product has to be listed under, so it is named here too -
  // otherwise it is simply invisible and the SKU looks finished.
  for (const f of LISTING_FIRMS) {
    const known = firms.some((d) => skuKey(d.firm) === skuKey(f.folder));
    if (!known) withoutFolder.push(f.folder);
  }

  return { sets, common, withoutFolder };
}

/** The same photos, flattened the way the register stores them. */
export function scannedFrom(sku: string, gallery: ImageGallery): ScannedImage[] {
  const out: ScannedImage[] = [];
  for (const set of gallery.sets) {
    for (const image of set.images) {
      out.push({
        id: image.id, name: image.name, mimeType: image.mimeType, modifiedTime: image.modifiedTime,
        sku, firm: set.firm, catalog: set.name, folderId: set.folderId,
      });
    }
  }
  for (const image of gallery.common) {
    out.push({
      id: image.id, name: image.name, mimeType: image.mimeType, modifiedTime: image.modifiedTime,
      sku, firm: COMMON_FIRM, catalog: COMMON_CATALOG, folderId: image.folderId,
    });
  }
  return out;
}

/**
 * One sweep of the whole PRODUCT IMAGE tree, for syncing every SKU at once.
 *
 * `skuGallery` re-reads the firm folders for each SKU it is asked about, which
 * is fine for one screen but would be hundreds of Drive requests for the whole
 * catalogue. This walks the tree level by level instead, asking about many
 * parent folders per request, so a full sync is a few dozen requests rather
 * than a few thousand.
 *
 * A firm whose folders could not be read is named in `unreadFirms`, and
 * `compareImages` then leaves that firm's registered photos alone — a passing
 * Drive error must never mark a photo missing.
 */
export type BulkScan = {
  scanned: ScannedImage[];
  firms: string[];
  unreadFirms: Set<string>;
  skuFolders: number;
  requests: number;
};

export async function scanAllImages(): Promise<BulkScan> {
  let requests = 0;
  const unreadFirms = new Set<string>();

  const top = await foldersIn([PRODUCT_IMAGES.rootFolderId]);
  requests += 1;
  const firms = top
    .filter((f) => f.id !== PRODUCT_IMAGES.commonFolderId)
    .map((f) => ({ firm: f.name.trim(), folderId: f.id }))
    .sort((a, b) => a.firm.localeCompare(b.firm));

  // Which firm each top-level folder belongs to; the shared folder counts as
  // its own firm so its photos are registered once rather than per firm.
  const firmOf = new Map<string, string>(firms.map((f) => [f.folderId, f.firm]));
  firmOf.set(PRODUCT_IMAGES.commonFolderId, COMMON_FIRM);

  const parents = [...firmOf.keys()];
  const skuFolders = await foldersIn(parents);
  requests += Math.ceil(parents.length / PARENT_GROUP);

  // Each SKU folder: which firm it is under and which SKU it is named after.
  type Place = { sku: string; firm: string; catalog: string };
  const place = new Map<string, Place>();
  for (const folder of skuFolders) {
    const parent = folder.parents?.find((id) => firmOf.has(id));
    if (!parent) continue;
    const firm = firmOf.get(parent)!;
    place.set(folder.id, {
      sku: folder.name.trim(),
      firm,
      catalog: firm === COMMON_FIRM ? COMMON_CATALOG : MAIN_SET,
    });
  }

  // One more level: a catalog folder inside a SKU folder keeps the SKU and
  // firm of its parent and takes its own name as the catalog.
  const skuFolderIds = [...place.keys()];
  if (skuFolderIds.length) {
    const subs = await foldersIn(skuFolderIds);
    requests += Math.ceil(skuFolderIds.length / PARENT_GROUP);
    for (const sub of subs) {
      const parent = sub.parents?.find((id) => place.has(id));
      if (!parent) continue;
      const up = place.get(parent)!;
      place.set(sub.id, { sku: up.sku, firm: up.firm, catalog: sub.name.trim() });
    }
  }

  const folderIds = [...place.keys()];
  const scanned: ScannedImage[] = [];
  for (let start = 0; start < folderIds.length; start += PARENT_GROUP) {
    const group = folderIds.slice(start, start + PARENT_GROUP);
    requests += 1;
    try {
      const files = await driveQuery<DriveImage & { parents?: string[] }>(
        `${parentsQuery(group)} and trashed = false and mimeType contains 'image/'`,
        "id,name,mimeType,modifiedTime,parents",
      );
      for (const file of files) {
        const parent = file.parents?.find((id) => place.has(id));
        if (!parent) continue;
        const at = place.get(parent)!;
        scanned.push({
          id: file.id, name: file.name, mimeType: file.mimeType,
          modifiedTime: file.modifiedTime ?? null,
          sku: at.sku, firm: at.firm, catalog: at.catalog, folderId: parent,
        });
      }
    } catch {
      // Could not read this group: treat every firm it covers as unread so
      // none of their registered photos is marked missing by this run.
      for (const id of group) unreadFirms.add(place.get(id)!.firm);
    }
  }

  return { scanned, firms: firms.map((f) => f.firm), unreadFirms, skuFolders: skuFolderIds.length, requests };
}
