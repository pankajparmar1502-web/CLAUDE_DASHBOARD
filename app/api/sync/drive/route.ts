import { NextResponse } from "next/server";
import { getStaff } from "@/lib/auth";
import { readConnection } from "@/lib/google";
import { runAnalysis } from "@/lib/pipeline";
import { pushFlagged } from "@/lib/risk-notify";
import { pushPackingLists } from "@/lib/packing-notify";
import { istToday } from "@/lib/ist";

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
  // A flagged order is only worth reporting on its dispatch day, so the
  // moment the labels land is the moment to say so. Once the folder is caught
  // up, not on every page of a long sync.
  let flagged = 0;
  // The day's packing list goes out with it, for the same reason and at the
  // same moment: each packer gets their own categories, split by marketplace,
  // instead of opening the dashboard and reading past four other people's.
  let packing: Awaited<ReturnType<typeof pushPackingLists>> =
    { sent: [], noChat: [], unassigned: [], nothingNew: true };

  if (!run.driveRemaining && run.orders_new) {
    flagged = await pushFlagged();
    packing = await pushPackingLists(istToday());
  }

  if (flagged) parts.push(`${flagged} flagged sent on Telegram`);
  if (packing.sent.length) parts.push(`packing list sent to ${packing.sent.join(", ")}`);
  // Said out loud rather than swallowed: a list that reached nobody looks
  // exactly like a clean run otherwise.
  if (packing.noChat.length) parts.push(`${packing.noChat.join(", ")} not linked to Telegram`);
  if (packing.unassigned.length) parts.push(`no packer set for ${packing.unassigned.join(", ")}`);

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
    flaggedSent: flagged,
    packing,
    errors: run.errors.slice(0, 5),
  });
}
