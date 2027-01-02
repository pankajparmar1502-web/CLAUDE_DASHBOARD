import { NextResponse } from "next/server";
import { requireStaff } from "@/lib/auth";
import { syncEvidence } from "@/lib/lbh-evidence";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/** Re-read Product LBH so claim sheets carry the latest proof. */
export async function POST() {
  await requireStaff();
  try {
    const { skus, links } = await syncEvidence();
    return NextResponse.json({
      ok: true,
      message: `${links} link${links === 1 ? "" : "s"} across ${skus} SKU${skus === 1 ? "" : "s"}.`,
    });
  } catch (e) {
    return NextResponse.json({ ok: false, message: (e as Error).message }, { status: 500 });
  }
}
