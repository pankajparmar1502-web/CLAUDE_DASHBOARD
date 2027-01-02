/*
 * The marketplace's own weight-correction template, filled in.
 *
 * It wants one row per disputed order: the parcel's real measurements and a
 * link to the photograph proving each one. Everything the dashboard already
 * knows is written in; what it cannot know — the marketplace's own FSN and
 * order item id, and the measurements taken by hand — is left blank to be
 * typed once, rather than guessed and argued over later.
 */
import { readFile } from "node:fs/promises";
import path from "node:path";
import { readZip, writeZip } from "./xlsx-zip";

export type ClaimRow = {
  orderId: string;
  sku: string;
  /** What the parcel actually weighs, in grams, where it is known. */
  grams: number | null;
  length: string; width: string; height: string; weight: string;
};

const SHEET = "xl/worksheets/sheet1.xml";
/** The template's own rows start under its three heading rows. */
const FIRST_ROW = 4;

const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

const text = (ref: string, v: string) =>
  v ? `<c r="${ref}" s="12" t="inlineStr"><is><t>${esc(v)}</t></is></c>`
    : `<c r="${ref}" s="12"/>`;

const number = (ref: string, v: number | null) =>
  v === null ? `<c r="${ref}" s="12"/>` : `<c r="${ref}" s="12"><v>${v}</v></c>`;

export async function buildLbhwSheet(rows: ClaimRow[]): Promise<Buffer> {
  const file = path.join(process.cwd(), "lib", "templates", "lbhw.xlsx");
  const entries = readZip(await readFile(file));
  const sheet = entries.find((e) => e.name === SHEET);
  if (!sheet) throw new Error("The template's first sheet is missing.");

  const xml = sheet.data.toString("utf8");
  const body = rows.map((r, i) => {
    const n = FIRST_ROW + i;
    return `<row r="${n}">`
      + text(`A${n}`, "")                 // FSN — held only by the marketplace
      + text(`B${n}`, r.orderId)
      + text(`C${n}`, "")                 // Order item id — likewise
      + text(`D${n}`, "") + text(`E${n}`, "") + text(`F${n}`, "")
      + number(`G${n}`, r.grams)
      + text(`H${n}`, r.length) + text(`I${n}`, r.width)
      + text(`J${n}`, r.height) + text(`K${n}`, r.weight)
      + "</row>";
  }).join("");

  /*
   * The template ships with a thousand blank, pre-styled rows. The ones being
   * filled are replaced and the rest left alone, so the sheet keeps its
   * formatting and its data validation below the rows written.
   */
  const start = xml.indexOf(`<row r="${FIRST_ROW}"`);
  if (start < 0) throw new Error("The template's row layout has changed.");
  const after = xml.indexOf(`<row r="${FIRST_ROW + rows.length}"`, start);
  const end = after < 0 ? xml.indexOf("</sheetData>", start) : after;

  sheet.data = Buffer.from(xml.slice(0, start) + body + xml.slice(end), "utf8");
  return writeZip(entries);
}
