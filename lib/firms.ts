// Which of our seller firms a label belongs to. GSTIN is decisive; the name is
// the fallback when the invoice block did not come through cleanly.
const FIRMS: [RegExp, string][] = [
  [/krishi\s*vanta/i, "Krishivanta"],
  [/vriksh/i, "Vrikshaaa"],
  [/baghban/i, "Baghban Mart"],
  [/evergreen/i, "Evergreen Agro And Gardening Mall"],
  [/van\s*[my]ora/i, "Vanyora"],
  [/green\s*[iu]\s*verse/i, "Greeniverse"],
];

// Greeniverse is not here yet — its GSTIN has not been given. Until it is,
// that firm is recognised by name and by the GV- file code only, which is
// weaker: a label whose name block did not come through cleanly will fall
// back to no firm rather than the wrong one.
const GSTIN_FIRMS: Record<string, string> = {
  "24DHKPP2245A1ZO": "Baghban Mart",
  "24HJEPP1441Q2ZR": "Vrikshaaa",
  "24QKNPS8026R1ZS": "Krishivanta",
  "24EVXPP8276F1ZO": "Evergreen Agro And Gardening Mall",
  "24HGUPS5972J1ZA": "Vanyora",
};

export function firmForGstin(gstin: string | null | undefined): string | null {
  return GSTIN_FIRMS[gstin?.trim().toUpperCase() ?? ""] ?? null;
}

export function firmOf(...texts: (string | null | undefined)[]): string | null {
  for (const text of texts) if (text) for (const [re, firm] of FIRMS) if (re.test(text)) return firm;
  return null;
}

/**
 * Which firm a settlement file belongs to.
 *
 * The full name is best, but these files are often named by a two-letter code
 * instead - BG-OCT-FLIP.xlsx, VK-JUL-MS.zip - and some arrive named only by a
 * UUID, where the folder above them is the only clue. KV is Krishivanta and VK
 * is Vrikshaaa; they are easy to read the wrong way round, so the codes are
 * matched only at the start of a name, followed by a separator.
 */
const FIRM_CODES: [RegExp, string][] = [
  [/^bg[-_ ]/i, "Baghban Mart"],
  [/^eg[-_ ]/i, "Evergreen Agro And Gardening Mall"],
  [/^kv[-_ ]/i, "Krishivanta"],
  [/^vk[-_ ]/i, "Vrikshaaa"],
  [/^vn[-_ ]/i, "Vanyora"],
  [/^gv[-_ ]/i, "Greeniverse"],
];

export function firmForFile(fileName: string, path: string[]): string | null {
  const name = fileName.trim();
  for (const [re, firm] of FIRM_CODES) if (re.test(name)) return firm;
  // The name first: a file inside a month folder still names its own seller.
  return firmOf(name, ...path.slice().reverse());
}

export function gstinForFirm(firm: string): string | null {
  return Object.entries(GSTIN_FIRMS).find(([, name]) => name === firm)?.[0] ?? null;
}

/** A seller account closed for good: its label pages are never imported again. */
export const isRetiredSeller = (text: string | null | undefined) => /green\s*hub\s*garden/i.test(text ?? "");

/** Evergreen has no Meesho account. */
export const MEESHO_FIRMS = ["Baghban Mart", "Vrikshaaa", "Krishivanta", "Vanyora", "Greeniverse"] as const;
export const FLIPKART_FIRMS = ["Baghban Mart", "Vrikshaaa", "Krishivanta", "Vanyora", "Greeniverse", "Evergreen Agro And Gardening Mall"] as const;
export const AMAZON_FIRMS = FLIPKART_FIRMS;
export const ORDER_FILE_FIRMS = { Meesho: MEESHO_FIRMS, Flipkart: FLIPKART_FIRMS, Amazon: AMAZON_FIRMS } as const;
export type OrderFilePlatform = keyof typeof ORDER_FILE_FIRMS;
export const ALL_FIRMS = [...FLIPKART_FIRMS] as const;

/**
 * The seller accounts a product has to be listed under before it counts as
 * done.
 *
 * A SKU is only ready when every one of these has what it needs, so the list
 * is written down here rather than read off whichever photo folders happen to
 * exist: an account with nothing in Drive yet would otherwise be skipped, and
 * the SKU would be called complete while that account had nothing.
 *
 * `folder` is the name the account's photo folder carries in Drive, which is
 * shorter than the firm's own name.
 */
export const LISTING_FIRMS = [
  { name: "Krishivanta", folder: "KRISHIVANTA" },
  { name: "Vrikshaaa", folder: "VRIKSHAA" },
  { name: "Baghban Mart", folder: "BAGHBAN" },
  { name: "Vanyora", folder: "VANYORA" },
  { name: "Greeniverse", folder: "GREENIVERSE" },
] as const;

/** Photos filed here belong to every account. */
export const SHARED_PHOTO_FOLDER = "COMMON";

/**
 * Who answers for each firm's money.
 *
 * An owner may carry more than one firm, and a firm has exactly one owner —
 * so an expense always has someone to approve it, and nobody can book a spend
 * against a firm that is not theirs. Pankaj is the exception: the shop's own
 * firm is his, and anything without an owner falls to him too.
 */
export const FIRM_OWNERS: Record<string, string> = {
  "Krishivanta": "Naitry",
  "Vanyora": "Naitry",
  "Baghban Mart": "Badal",
  "Vrikshaaa": "Meghana",
  "Evergreen Agro And Gardening Mall": "Pankaj",
  "Greeniverse": "Pankaj",
};

/** The firms a person may book an expense against. */
export function firmsOwnedBy(member: string): string[] {
  const own = ALL_FIRMS.filter((f) => FIRM_OWNERS[f] === member);
  // Pankaj approves everything, so he can also enter against anything.
  return member === "Pankaj" ? [...ALL_FIRMS] : own;
}
