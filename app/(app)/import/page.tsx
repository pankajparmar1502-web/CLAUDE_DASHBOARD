import { redirect } from "next/navigation";
import { requireStaff } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { PageHeader } from "@/components/page-header";
import { Card, CardBody, CardHeader, CardTitle } from "@/components/ui/card";
import { Importer } from "./importer";
import { OrderFileImport } from "./order-file-import";

export const dynamic = "force-dynamic";

const COUNTED = [
  "orders", "settlement_lines", "order_parcel_labels", "order_returns", "order_exclusions",
  "master_skus", "sku_mappings", "sku_pricing", "sku_listings", "meesho_catalog_items",
  "packaging_materials", "packaging_recipes", "listing_images", "source_files",
  "expenses", "support_tickets", "shop_sales", "settlement_files",
] as const;

export default async function ImportPage() {
  const staff = await requireStaff();
  if (!staff.isAdmin) redirect("/dashboard");

  const supabase = await createClient();
  const client = supabase as unknown as {
    from: (table: string) => { select: (cols: string, opts: { count: "exact"; head: true }) => Promise<{ count: number | null }> };
  };
  const counts = await Promise.all(
    COUNTED.map(async (t) => {
      const { count } = await client.from(t).select("*", { count: "exact", head: true });
      return [t, count ?? 0] as const;
    }),
  );

  return (
    <>
      <PageHeader
        title="Import data"
        subtitle="Load a database backup into this project. Rows that already exist are skipped, so running it twice is safe."
      />

      <div className="grid gap-4 lg:grid-cols-[1.4fr_1fr]">
        <Card>
          <CardHeader><CardTitle>Upload a backup</CardTitle></CardHeader>
          <CardBody><Importer /></CardBody>
        </Card>

        <Card>
          <CardHeader><CardTitle>Rows in the database now</CardTitle></CardHeader>
          <CardBody className="p-0">
            <dl className="divide-y divide-ink-100 text-[13px]">
              {counts.map(([table, n]) => (
                <div key={table} className="flex items-center justify-between gap-4 px-4 py-2">
                  <dt className="sku text-ink-600">{table}</dt>
                  <dd className={n > 0 ? "tabular font-medium text-ink-900" : "tabular text-ink-400"}>
                    {n.toLocaleString("en-IN")}
                  </dd>
                </div>
              ))}
            </dl>
          </CardBody>
        </Card>
      </div>

      <Card className="mt-4">
        <CardHeader><CardTitle>Monthly order report</CardTitle></CardHeader>
        <CardBody><OrderFileImport /></CardBody>
      </Card>
    </>
  );
}
