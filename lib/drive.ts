// Walking the Drive tree. Everything is read-only: the connection is granted
// drive.readonly, so nothing here can change a file in the user's Drive.
import { FOLDER_MIME, findFolderByName, listChildren, type DriveFile } from "./google";

export type DrivePdf = { id: string; name: string; path: string[]; modifiedTime: string | null };
export type DriveSheet = DrivePdf;

/** "PAYMENT DATA" = "PAYMENTS DATA  " — case, spacing and a plural S all ignored. */
export const sameFolderName = (a: string, b: string) => {
  const n = (s: string) => s.toLowerCase().replace(/\s+/g, " ").trim().replace(/^payments\b/, "payment");
  return n(a) === n(b);
};

async function rootFolder(rootName: string): Promise<DriveFile> {
  const found = await findFolderByName(rootName.trim());
  if (found) return found;
  throw new Error(`The Drive folder "${rootName}" was not found. Check the folder name in Settings, and that the connected Google account can see it.`);
}

/**
 * Every file under the root whose name matches, with the folder path below the
 * root, e.g. ["2026", "OCTOBER", "MEESHO", "18-10-2026"]. The dispatch date is
 * read from that path and never from the file's own contents.
 */
async function walk(rootName: string, keep: (f: DriveFile) => boolean): Promise<DrivePdf[]> {
  const root = await rootFolder(rootName);
  const out: DrivePdf[] = [];
  const queue: { id: string; path: string[] }[] = [{ id: root.id, path: [] }];
  while (queue.length) {
    const cur = queue.shift();
    if (!cur) break;
    for (const f of await listChildren(cur.id)) {
      if (f.mimeType === FOLDER_MIME) queue.push({ id: f.id, path: [...cur.path, f.name.trim()] });
      else if (keep(f)) out.push({ id: f.id, name: f.name.trim(), path: cur.path, modifiedTime: f.modifiedTime ?? null });
    }
  }
  return out;
}

export const listDrivePdfs = (rootName: string) =>
  walk(rootName, (f) => f.mimeType === "application/pdf" || /\.pdf$/i.test(f.name));

export const listDriveSheets = (rootName: string) =>
  walk(rootName, (f) =>
    /\.(xlsx?|csv|zip)$/i.test(f.name.trim()) ||
    f.mimeType === "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");

/** Everything under a root, whatever kind of file it is. */
export const listDriveFiles = (rootName: string) => walk(rootName, () => true);

export const listDriveImages = (rootName: string) =>
  walk(rootName, (f) => f.mimeType.startsWith("image/") || /\.(jpe?g|png|webp|gif|avif)$/i.test(f.name));

const title = (s: string) => s.trim().toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());
const PLATFORMS: [RegExp, string][] = [[/meesho/i, "Meesho"], [/flipkart/i, "Flipkart"], [/amazon/i, "Amazon"]];

/** The folder path decides the platform; the label's own guess is the fallback. */
export function platformOf(path: string[], fallback: string): string {
  for (const seg of path) for (const [re, p] of PLATFORMS) if (re.test(seg)) return p;
  return fallback;
}

/** Year = the first four-digit segment; month = whatever follows it. */
export function yearMonthOf(path: string[]): { year: string | null; month: string | null } {
  const i = path.findIndex((s) => /^\d{4}(-\d{2,4})?$/.test(s.trim()));
  const year = i >= 0 ? path[i] : undefined;
  const month = i >= 0 ? path[i + 1] : undefined;
  return { year: year?.trim() ?? null, month: month ? title(month) : null };
}
