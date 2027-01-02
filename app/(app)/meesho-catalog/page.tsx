import { requireStaff } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { readAll } from "@/lib/orders";
import { MEESHO_FIRMS } from "@/lib/firms";
import { masterResolver, normSku, stripListingSuffix, type Mapping } from "@/lib/sku";
import { CatalogView, type CatalogItem } from "./catalog-view";

export const dynamic = "force-dynamic";

export default async function MeeshoCatalogPage() {
  await requireStaff();
  const supabase = await createClient();

  const [items, masters, mappings] = await Promise.all([
    readAll<{
      id: string; firm_name: string; sku: string; catalog_id: string | null; product_name: string | null;
      selling_price: number | null; catalog_status: string; category: string | null; synced_at: string;
    }>((a, b) =>
      supabase.from("meesho_catalog_items")
        .select("id,firm_name,sku,catalog_id,product_name,selling_price,catalog_status,category,synced_at")
        .order("firm_name").order("sku").range(a, b)),
    readAll<{ code: string; category: string; shop_only: boolean }>((a, b) =>
      supabase.from("master_skus").select("code,category,shop_only").order("code").range(a, b)),
    readAll<Mapping>((a, b) => supabase.from("sku_mappings").select("raw_sku,master_code").order("raw_sku").range(a, b)),
  ]);

  const toMaster = masterResolver(mappings, masters.map((m) => m.code));
  const categoryOf = new Map(masters.map((m) => [m.code, m.category]));
  const rows: CatalogItem[] = items.map((it) => {
    // The listing's own SKU first, its suffix-stripped form second. A mapping
    // saved from this screen is keyed on the SKU as the marketplace writes it,
    // and stripping first also ate the real V in a code like (P) AGLO SILV.
    const master = toMaster(it.sku) ?? toMaster(stripListingSuffix(it.sku));
    return {
      id: it.id, account: it.firm_name, sku: it.sku,
      catalogId: it.catalog_id, product: it.product_name,
      price: it.selling_price == null ? null : Number(it.selling_price),
      status: it.catalog_status,
      category: it.category ?? (master ? categoryOf.get(master) ?? "" : ""),
      master,
      mismatch: !master,
    };
  });

  /*
   * What each account already has listed.
   *
   * Built from the resolved rows, not from the raw listing codes: an account
   * often sells a SKU under its own name — "(S) Sygonum PNK" for the Master
   * SKU "(P)SIGNIUMPINK" — and matching on the written code alone ignored the
   * mapping that ties the two together, so a live listing sat in Pending.
   * Both written forms are kept too, for listings with no mapping yet, and
   * the code is kept whole as well as suffix-stripped, because a SKU like
   * (P) AGLO SILV simply ends in V and is not a variation of anything.
   */
  const listedByAccount = new Map<string, Set<string>>();
  for (const r of rows) {
    const set = listedByAccount.get(r.account) ?? new Set<string>();
    set.add(normSku(r.sku));
    set.add(normSku(stripListingSuffix(r.sku)));
    if (r.master) set.add(normSku(r.master));
    listedByAccount.set(r.account, set);
  }

  /*
   * Every e-commerce Master SKU with no listing in a given account is Pending
   * there. The accounts come from the firm list as well as from the file, so
   * a seller account with nothing uploaded yet still shows — with everything
   * pending, which is exactly what a new account needs to see.
   */
  const accounts = [...new Set([...MEESHO_FIRMS, ...items.map((i) => i.firm_name)])].sort();
  const pending: CatalogItem[] = [];
  for (const account of accounts) {
    const listed = listedByAccount.get(account) ?? new Set<string>();
    for (const m of masters) {
      if (m.shop_only) continue;
      if (listed.has(normSku(m.code))) continue;
      pending.push({
        id: `${account}:${m.code}`, account, sku: m.code, catalogId: null, product: null,
        price: null, status: "Pending", category: m.category, master: m.code, mismatch: false,
      });
    }
  }

  return (
    <CatalogView platform="Meesho" rows={rows} pending={pending} accounts={accounts}
      masterCodes={masters.map((m) => m.code)} />
  );
}
