/**
 * SKU matching ignores letter case and cosmetic spacing everywhere - on labels,
 * in catalogs, in Drive folder names and in settlement sheets.
 */
export function normSku(value: string | null | undefined): string {
  return (value ?? "").replace(/\s+/g, " ").trim().toUpperCase();
}

/** A key that also ignores spacing entirely, for the loosest comparisons. */
export function tightSku(value: string | null | undefined): string {
  return (value ?? "").replace(/\s+/g, "").toUpperCase();
}

export type Mapping = { raw_sku: string; master_code: string; flipkart_mapping?: boolean };

/** raw SKU -> Master SKU, built once and reused across a page. */
export function masterResolver(mappings: Mapping[], masters: string[]) {
  const byRaw = new Map<string, string>();
  for (const m of mappings) byRaw.set(normSku(m.raw_sku), m.master_code);
  const byMaster = new Map<string, string>();
  for (const code of masters) byMaster.set(normSku(code), code);

  return (raw: string | null | undefined): string | null => {
    const key = normSku(raw);
    if (!key) return null;
    return byMaster.get(key) ?? byRaw.get(key) ?? null;
  };
}

/** Listing suffixes the team uses: * second listing, V variation, V* both. */
export function stripListingSuffix(value: string): string {
  return value.replace(/\s*V?\*?$/i, "").trim();
}
