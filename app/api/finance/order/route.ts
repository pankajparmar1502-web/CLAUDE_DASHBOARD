import { NextResponse } from "next/server";
import { requireStaff } from "@/lib/auth";
import { db } from "@/lib/db-facade";

export const dynamic = "force-dynamic";

export type OrderLine = {
  kind: string; status: string | null; return_type: string | null;
  payment_date: string | null; sku: string | null; quantity: number | null;
  platform: string | null; firm: string | null;
  sale: number; sale_return: number; commission: number; fixed_fee: number;
  collection_fee: number; shipping: number; return_charges: number;
  ads: number; tax: number; recovery: number; compensation: number; other: number;
  settlement: number; dead_weight: number | null; volumetric_weight: number | null;
  shipping_zone: string | null; sub_category: string | null;
};

/**
 * Everything the settlement files say about one order.
 *
 * Flipkart writes the order item id while the label carries OD in front of it,
 * and Meesho's sub-order id ends in _1, so a person reading either off a
 * parcel should find the order without having to know which is which.
 */
export async function GET(request: Request) {
  await requireStaff();

  const raw = (new URL(request.url).searchParams.get("ref") ?? "").trim();
  if (raw.length < 4) return NextResponse.json({ lines: [], tried: [] });

  const tried = [raw];
  const bare = raw.replace(/^od/i, "");
  if (bare !== raw) tried.push(bare);
  const noSuffix = bare.replace(/_\d+$/, "");
  if (noSuffix !== bare) tried.push(noSuffix);

  const d = db();
  const { data, error } = await d
    .from("settlement_lines")
    .select("kind,status,return_type,payment_date,sku,quantity,platform,firm,sale,sale_return,commission,fixed_fee,collection_fee,shipping,return_charges,ads,tax,recovery,compensation,other,settlement,dead_weight,volumetric_weight,shipping_zone,sub_category,ref")
    .in("ref", tried)
    .order("payment_date");

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  // Nothing on an exact match: the person may have typed part of it.
  if (!data?.length) {
    const { data: near } = await d
      .from("settlement_lines")
      .select("ref,platform,firm,sku,payment_date,settlement")
      .like("ref", `%${noSuffix}%`)
      .limit(10);
    return NextResponse.json({ lines: [], near: near ?? [], tried });
  }

  return NextResponse.json({ lines: data, tried });
}
