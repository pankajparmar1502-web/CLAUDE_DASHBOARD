import { NextResponse } from "next/server";
import { requireStaff } from "@/lib/auth";
import { buildLbhwSheet, type ClaimRow } from "@/lib/lbhw-sheet";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

/** The filled weight-correction template for a batch of disputed orders. */
export async function POST(req: Request) {
  await requireStaff();
  const { rows } = (await req.json()) as { rows: ClaimRow[] };
  if (!rows?.length) {
    return NextResponse.json({ ok: false, message: "No orders to put on the sheet." }, { status: 400 });
  }

  const file = await buildLbhwSheet(rows);
  return new NextResponse(new Uint8Array(file), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": 'attachment; filename="Reverse Shipment LBHW correction.xlsx"',
    },
  });
}
