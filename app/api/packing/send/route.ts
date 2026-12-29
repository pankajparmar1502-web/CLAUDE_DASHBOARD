import { NextResponse } from "next/server";
import { getStaff } from "@/lib/auth";
import { pushPackingLists } from "@/lib/packing-notify";
import { istToday } from "@/lib/ist";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

/**
 * Send the day's packing list on demand.
 *
 * The sync sends it by itself, but only when that sync brought new orders in.
 * A folder already read is the common case by mid-morning — a second sync
 * finds nothing new and so sends nothing — and the list still has to reach
 * the packers. This sends it for whatever day is asked for, however many
 * times it is asked.
 */
export async function POST(request: Request) {
  const staff = await getStaff();
  if (!staff?.role) return NextResponse.json({ error: "Staff access required." }, { status: 403 });

  let day = istToday();
  try {
    const body = (await request.json()) as { day?: string } | null;
    if (body?.day && /^\d{4}-\d{2}-\d{2}$/.test(body.day)) day = body.day;
  } catch { /* no body: today */ }

  const result = await pushPackingLists(day);

  const parts: string[] = [];
  if (result.sent.length) parts.push(`sent to ${result.sent.join(", ")}`);
  else if (result.nothingNew) parts.push("nothing new since the last list");
  else parts.push("nothing to send");
  if (result.noChat.length) parts.push(`${result.noChat.join(", ")} not linked to Telegram`);
  if (result.unassigned.length) parts.push(`no packer set for ${result.unassigned.join(", ")}`);

  return NextResponse.json({ ok: true, day, summary: parts.join(" · "), ...result });
}
