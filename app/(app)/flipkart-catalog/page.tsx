import { requireStaff } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { readAll } from "@/lib/orders";
import { masterResolver, stripListingSuffix, type Mapping } from "@/lib/sku";
import { CatalogView, type CatalogItem } from "../meesho-catalog/catalog-view";
import { Card, CardBody } from "@/components/ui/card";
import { prettyDateTime } from "@/lib/ist";

export const dynamic = "force-dynamic";

export default async function FlipkartCatalogPage() {
  await requireStaff();
  const supabase = await createClient();

  const [accountsRaw, items, masters, mappings] = await Promise.all([
    readAll<{ id: string; firm_name: string; last_synced_at: string | null; last_sync_status: string; last_sync_error: string | null }>((a, b) =>
      supabase.from("flipkart_accounts").select("id,firm_name,last_synced_at,last_sync_status,last_sync_error").order("id").range(a, b)),
    readAll<{ id: string; account_id: string; listing_id: string; sku: string; fsn: string | null; product_name: string | null; selling_price: number | null; listing_status: string | null }>((a, b) =>
      supabase.from("flipkart_catalog_items").select("id,account_id,listing_id,sku,fsn,product_name,selling_price,listing_status").order("id").range(a, b)),
    readAll<{ code: string; category: string; shop_only: boolean }>((a, b) =>
      supabase.from("master_skus").select("code,category,shop_only").order("code").range(a, b)),
    readAll<Mapping>((a, b) => supabase.from("sku_mappings").select("raw_sku,master_code").order("raw_sku").range(a, b)),
  ]);

  const toMaster = masterResolver(mappings, masters.map((m) => m.code));
  const categoryOf = new Map(masters.map((m) => [m.code, m.category]));
  const accountName = new Map(accountsRaw.map((a) => [a.id, a.firm_name]));

  const rows: CatalogItem[] = items.map((it) => {
    // The listing's own SKU first, its suffix-stripped form second. A mapping
    // saved from this screen is keyed on the SKU as the marketplace writes it,
    // and stripping first also ate the real V in a code like (P) AGLO SILV.
    const master = toMaster(it.sku) ?? toMaster(stripListingSuffix(it.sku));
    return {
      id: it.id, account: accountName.get(it.account_id) ?? "Unknown", sku: it.sku,
      catalogId: it.fsn ?? it.listing_id, product: it.product_name,
      price: it.selling_price == null ? null : Number(it.selling_price),
      status: it.listing_status ?? "Unknown",
      category: master ? categoryOf.get(master) ?? "" : "",
      master, mismatch: !master,
    };
  });

  const problems = accountsRaw.filter((a) => a.last_sync_status !== "OK" && a.last_sync_error);

  return (
    <>
      {problems.length > 0 && (
        <Card className="mb-4 border-orange-200 bg-danger-bg">
          <CardBody className="space-y-1 text-[13px] text-danger">
            {problems.map((a) => (
              <div key={a.id}>
                <span className="font-semibold">{a.firm_name}:</span> {a.last_sync_error}
                {a.last_synced_at ? <span className="text-ink-500"> &middot; last tried {prettyDateTime(a.last_synced_at)}</span> : null}
              </div>
            ))}
          </CardBody>
        </Card>
      )}
      <CatalogView platform="Flipkart" rows={rows} pending={[]}
        accounts={accountsRaw.map((a) => a.firm_name).sort()}
        masterCodes={masters.map((m) => m.code)} />
    </>
  );
}
