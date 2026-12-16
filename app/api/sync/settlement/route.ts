import { NextResponse } from "next/server";
import { getStaff } from "@/lib/auth";
import { readConnection } from "@/lib/google";
import { syncSettlements } from "@/lib/settlement-sync";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/**
 * Re-read the settlement files from Drive. Manual only, admin only.
 *
 * One call takes a budget of files and reports how many are still waiting, so
 * the button can keep calling until PAYMENT DATA is caught up rather than
 * holding a request open past the function's time limit.
 */
export async function POST(request: Request) {
  const staff = await getStaff();
  if (!staff?.isAdmin) {
    return NextResponse.json({ error: "Administrator access required." }, { status: 403 });
  }

  const connection = await readConnection();
  if (!connection?.refresh_token) {
    return NextResponse.json(
      { error: "Google Drive is not connected. Open Settings and press Connect Google Drive." },
      { status: 400 },
    );
  }

  let budget = 6;
  let root = "PAYMENT DATA";
  try {
    const body = (await request.json()) as { budget?: number; root?: string } | null;
    if (body?.budget && Number.isFinite(body.budget)) budget = Math.min(20, Math.max(1, Math.trunc(body.budget)));
    if (body?.root?.trim()) root = body.root.trim();
  } catch { /* no body: the defaults stand */ }

  try {
    const run = await syncSettlements(root, budget);
    const parts = [
      `${run.files} file${run.files === 1 ? "" : "s"} read`,
      `${run.lines} line${run.lines === 1 ? "" : "s"} written`,
    ];
    if (run.duplicates) parts.push(`${run.duplicates} duplicate${run.duplicates === 1 ? "" : "s"} dropped`);
    if (run.failed) parts.push(`${run.failed} failed`);
    if (run.remaining) parts.push(`${run.remaining} still waiting`);

    return NextResponse.json({
      ok: true,
      summary: parts.join(", "),
      remaining: run.remaining,
      files: run.files,
      lines: run.lines,
      duplicates: run.duplicates,
      failed: run.failed,
      outcomes: run.outcomes.slice(0, 20),
    });
  } catch (e) {
    const message = e instanceof Error ? e.message : "Settlement sync failed.";
    return NextResponse.json({ error: message }, { status: 409 });
  }
}
