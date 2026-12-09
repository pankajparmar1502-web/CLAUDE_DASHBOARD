import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import { getStaff } from "@/lib/auth";
import { db } from "@/lib/db-facade";
import { csvExclusionFields, csvOrderRows, csvReturnFields, isCancelledStatus, type CsvOrder, type OrderFilePlatform } from "@/lib/order-csv";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

type Body = {
  platform?: OrderFilePlatform;
  firm?: string;
  filename?: string;
  orders?: CsvOrder[];
};

const PLATFORMS: OrderFilePlatform[] = ["Meesho", "Flipkart", "Amazon"];

/**
 * One batch of a monthly order report.
 *
 * The file is read in the browser and sent here in batches, because a month of
 * orders is far larger than a single request may carry. Every step is written
 * so a repeated batch changes nothing: an order already present is left
 * exactly as it is, and a return or cancellation is recorded only where that
 * order has no open one already.
 */
export async function POST(request: Request) {
  const staff = await getStaff();
  if (!staff?.isAdmin) return NextResponse.json({ error: "Admin access required." }, { status: 403 });

  const body = (await request.json().catch(() => null)) as Body | null;
  const platform = body?.platform;
  const firm = body?.firm?.trim();
  const filename = body?.filename?.trim();
  const orders = body?.orders ?? [];

  if (!platform || !PLATFORMS.includes(platform)) return NextResponse.json({ error: "Choose a marketplace." }, { status: 400 });
  if (!firm) return NextResponse.json({ error: "Choose which firm this report belongs to." }, { status: 400 });
  if (!filename) return NextResponse.json({ error: "The file name is missing." }, { status: 400 });
  if (!orders.length) return NextResponse.json({ ok: true, imported: 0, already: 0, returns: 0, cancelled: 0 });

  const d = db();

  // One source_files row per report, reused across the batches of that report.
  const hash = createHash("sha256").update(`${platform}:${firm}:${filename}`).digest("hex");
  const { data: prior } = await d.from("source_files").select<{ id: string }>("id").eq("file_hash", hash).limit(1).maybeSingle();
  let fileId = prior?.id;
  if (!fileId) {
    const { data: rec, error } = await d.from("source_files").insert({
      source: "csv", filename, file_hash: hash, status: "PROCESSED",
      uploaded_by: staff.id, processed_at: new Date().toISOString(),
    }).select("id").single<{ id: string }>();
    if (error || !rec) return NextResponse.json({ error: error?.message ?? "Could not record the file." }, { status: 500 });
    fileId = rec.id;
  }

  try {
    // What is already in the database decides what this batch does.
    const known = new Map<string, { id: string; awb: string | null }>();
    const readOrders = async (nums: string[]) => {
      for (let i = 0; i < nums.length; i += 200) {
        const { data, error } = await d.from("orders")
          .select<{ id: string; order_number: string; awb: string | null }[]>("id, order_number, awb")
          .in("order_number", nums.slice(i, i + 200));
        if (error) throw new Error(error.message);
        data?.forEach((row) => known.set(row.order_number, { id: row.id, awb: row.awb }));
      }
    };
    await readOrders(orders.map((o) => o.order_number));
    const already = known.size;

    const fresh = csvOrderRows(orders.filter((o) => !known.has(o.order_number)), {
      marketplace: platform, firm, filename, source_file_id: fileId,
    });
    for (let i = 0; i < fresh.length; i += 200) {
      const { error } = await d.from("orders")
        .upsert(fresh.slice(i, i + 200), { onConflict: "order_number", ignoreDuplicates: true });
      if (error) throw new Error(error.message);
    }

    // Returned and cancelled rows: at most one open entry per order, ever.
    const returned = orders.filter((o) => o.ret);
    const cancelled = orders.filter((o) => isCancelledStatus(o.status));
    const closing = [...returned, ...cancelled];
    await readOrders(closing.filter((o) => !known.has(o.order_number)).map((o) => o.order_number));

    const ids = closing.flatMap((o) => known.get(o.order_number)?.id ?? []);
    const open = new Set<string>();
    for (let i = 0; i < ids.length; i += 100) {
      const part = ids.slice(i, i + 100);
      const [r, x] = await Promise.all([
        d.from("order_returns").select<{ order_id: string | null }[]>("order_id").in("order_id", part).is("restored_at", null),
        d.from("order_exclusions").select<{ order_id: string | null }[]>("order_id").in("order_id", part).is("restored_at", null),
      ]);
      if (r.error || x.error) throw new Error(r.error?.message ?? x.error?.message ?? "Could not read returns");
      [...(r.data ?? []), ...(x.data ?? [])].forEach((row) => { if (row.order_id) open.add(row.order_id); });
    }

    const returnRows = returned.flatMap((o) => {
      const order = known.get(o.order_number);
      const fields = csvReturnFields(o);
      return order && fields && !open.has(order.id)
        ? [{ order_id: order.id, order_number: o.order_number, awb: order.awb, ...fields, marked_by: staff.id, marked_by_email: staff.email || null }]
        : [];
    });
    for (let i = 0; i < returnRows.length; i += 200) {
      const { error } = await d.from("order_returns").insert(returnRows.slice(i, i + 200));
      if (error) throw new Error(error.message);
    }

    const exclusionRows = cancelled.flatMap((o) => {
      const order = known.get(o.order_number);
      const fields = csvExclusionFields(o);
      return order && fields && !open.has(order.id)
        ? [{ order_id: order.id, order_number: o.order_number, awb: order.awb, ...fields, marked_by: staff.id }]
        : [];
    });
    for (let i = 0; i < exclusionRows.length; i += 200) {
      const { error } = await d.from("order_exclusions").insert(exclusionRows.slice(i, i + 200));
      if (error) throw new Error(error.message);
    }

    return NextResponse.json({
      ok: true,
      imported: fresh.length,
      already,
      returns: returnRows.length,
      cancelled: exclusionRows.length,
    });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Import failed" }, { status: 500 });
  }
}
