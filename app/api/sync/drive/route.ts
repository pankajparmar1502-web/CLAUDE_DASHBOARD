import { NextResponse } from "next/server";
import { getStaff } from "@/lib/auth";
import { readConnection } from "@/lib/google";
import { runAnalysis } from "@/lib/pipeline";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/**
 * Drive sync. Manual only — it never runs on a timer.
 *
 * One call reads a budget of PDFs and reports how many are still waiting, so
 * the button can keep calling until the folder is caught up rather than
 * holding one request open past the function's time limit.
 */
export async function POST(request: Request) {
  const staff = await getStaff();
  if (!staff?.role) return NextResponse.json({ error: "Staff access required." }, { status: 403 });

  const connection = await readConnection();
  if (!connection?.refresh_token) {
    return NextResponse.json(
      { error: "Google Drive is not connected yet. Open Settings and press Connect Google Drive." },
      { status: 400 },
    );
  }

  let budget = 8;
  try {
    const body = (await request.json()) as { budget?: number } | null;
    if (body?.budget && Number.isFinite(body.budget)) budget = Math.min(40, Math.max(1, Math.trunc(body.budget)));
  } catch { /* no body: the default budget stands */ }

  const run = await runAnalysis("manual", { drive: true, driveBudget: budget });
  if (!run.ok) return NextResponse.json({ error: run.message ?? "Sync failed" }, { status: 409 });

  const parts = [
    `${run.files_processed} file${run.files_processed === 1 ? "" : "s"} read`,
    `${run.orders_new} new order${run.orders_new === 1 ? "" : "s"}`,
  ];
  if (run.files_failed) parts.push(`${run.files_failed} failed`);
  if (run.files_duplicate) parts.push(`${run.files_duplicate} already seen`);
  if (run.driveRemaining) parts.push(`${run.driveRemaining} still waiting`);

  return NextResponse.json({
    ok: true,
    summary: parts.join(", "),
    remaining: run.driveRemaining,
    processed: run.files_processed,
    failed: run.files_failed,
    orders: run.orders_new,
    risk: { red: run.red, yellow: run.yellow, green: run.green },
    errors: run.errors.slice(0, 5),
  });
}
