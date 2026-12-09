// Which of our seller firms a label belongs to. GSTIN is decisive; the name is
// the fallback when the invoice block did not come through cleanly.
const FIRMS: [RegExp, string][] = [
  [/krishi\s*vanta/i, "Krishivanta"],
  [/vriksh/i, "Vrikshaaa"],
  [/baghban/i, "Baghban Mart"],
  [/evergreen/i, "Evergreen Agro And Gardening Mall"],
  [/van\s*[my]ora/i, "Vanyora"],
];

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

export function gstinForFirm(firm: string): string | null {
  return Object.entries(GSTIN_FIRMS).find(([, name]) => name === firm)?.[0] ?? null;
}

/** A seller account closed for good: its label pages are never imported again. */
export const isRetiredSeller = (text: string | null | undefined) => /green\s*hub\s*garden/i.test(text ?? "");

/** Evergreen has no Meesho account. */
export const MEESHO_FIRMS = ["Baghban Mart", "Vrikshaaa", "Krishivanta", "Vanyora"] as const;
export const FLIPKART_FIRMS = ["Baghban Mart", "Vrikshaaa", "Krishivanta", "Vanyora", "Evergreen Agro And Gardening Mall"] as const;
export const AMAZON_FIRMS = FLIPKART_FIRMS;
export const ORDER_FILE_FIRMS = { Meesho: MEESHO_FIRMS, Flipkart: FLIPKART_FIRMS, Amazon: AMAZON_FIRMS } as const;
export type OrderFilePlatform = keyof typeof ORDER_FILE_FIRMS;
export const ALL_FIRMS = [...FLIPKART_FIRMS] as const;
