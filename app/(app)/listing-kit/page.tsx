import { requireStaff } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { PageHeader } from "@/components/page-header";
import { Card, CardBody } from "@/components/ui/card";
import { ListingKitView, type ListingRow, type MasterRow } from "./listing-kit-view";

export const dynamic = "force-dynamic";

export default async function ListingKitPage({
  searchParams,
}: {
  searchParams: Promise<{ sku?: string }>;
}) {
  await requireStaff();
  const { sku } = await searchParams;

  const supabase = await createClient();
  const client = supabase as unknown as {
    from: (t: string) => { select: (c: string) => { order: (col: string) => Promise<{ data: unknown }> } };
  };

  const [{ data: masters }, { data: listings }] = await Promise.all([
    client.from("master_skus").select("code, category, shop_only").order("code"),
    client.from("sku_listings").select("sku, product_title, description, keywords, listing_category, length_cm, width_cm, height_cm, weight_g").order("sku"),
  ]);

  const all = (masters as MasterRow[] | null) ?? [];
  const content = (listings as ListingRow[] | null) ?? [];
  const chosen = sku && all.some((m) => m.code === sku) ? sku : all[0]?.code ?? null;

  if (!chosen) {
    return (
      <>
        <PageHeader title="Listing Kit" subtitle="Everything a marketplace asks for, in one place per Master SKU." />
        <Card><CardBody className="text-[13px] text-ink-600">
          There are no Master SKUs yet. Add one on the SKUs screen, then come back here to write its listing.
        </CardBody></Card>
      </>
    );
  }

  return (
    <>
      <PageHeader
        title="Listing Kit"
        subtitle="Everything a marketplace asks for, in one place per Master SKU: the title, the copy, the box it ships in, and the photos as Drive holds them."
      />
      <ListingKitView
        masters={all}
        listing={content.find((l) => l.sku === chosen) ?? null}
        sku={chosen}
      />
    </>
  );
}
