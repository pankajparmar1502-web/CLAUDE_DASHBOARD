import { NextResponse } from "next/server";
import { db } from "@/lib/db-facade";
import { SHOP, distanceM } from "@/lib/attendance";
import { istToday } from "@/lib/ist";

export const dynamic = "force-dynamic";

/**
 * The staff punch page is the one part of this dashboard that is open without
 * a sign-in, so it is deliberately narrow: a name and a four-digit PIN, and the
 * phone must be within the shop's geofence. It can only ever stamp today's
 * in or out time for the person whose PIN matched — nothing else is readable
 * or writable through it.
 */
export async function GET() {
  const d = db();
  const { data } = await d.from("team_members").select<{ name: string }[]>("name").order("name");
  return NextResponse.json({ names: (data ?? []).map((r) => r.name) });
}

type Body = { name?: string; pin?: string; lat?: number; lng?: number; action?: "in" | "out" };

export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as Body | null;
  const name = body?.name?.trim();
  const pin = body?.pin?.trim();
  const { lat, lng, action } = body ?? {};

  if (!name || !pin || !/^\d{4}$/.test(pin)) return NextResponse.json({ error: "Enter your name and your 4-digit PIN." }, { status: 400 });
  if (typeof lat !== "number" || typeof lng !== "number") return NextResponse.json({ error: "Location is needed to punch. Allow location access and try again." }, { status: 400 });
  if (action !== "in" && action !== "out") return NextResponse.json({ error: "Choose Punch In or Punch Out." }, { status: 400 });

  const d = db();
  const { data: member } = await d.from("team_members")
    .select<{ name: string; pin: string | null }>("name, pin").eq("name", name).maybeSingle();
  // One message for both, so the page cannot be used to find out who exists.
  if (!member || !member.pin || member.pin !== pin) {
    return NextResponse.json({ error: "That name and PIN do not match." }, { status: 401 });
  }

  const dist = distanceM(lat, lng, SHOP.lat, SHOP.lng);
  if (dist > SHOP.radiusM) {
    return NextResponse.json({ error: `You are about ${dist} m from the shop. Punch once you have arrived.` }, { status: 403 });
  }

  const day = istToday();
  const now = new Date().toISOString();
  const { data: row } = await d.from("staff_attendance")
    .select<{ id: string; in_at: string | null; out_at: string | null }>("id, in_at, out_at")
    .eq("staff_name", member.name).eq("work_date", day).maybeSingle();

  if (action === "in") {
    if (row?.in_at) return NextResponse.json({ error: "Today's Punch In is already recorded." }, { status: 409 });
    const { error } = row
      ? await d.from("staff_attendance").update({ in_at: now, in_distance_m: dist, status: "Present" }).eq("id", row.id)
      : await d.from("staff_attendance").insert({ staff_name: member.name, work_date: day, in_at: now, in_distance_m: dist, status: "Present" });
    if (error) return NextResponse.json({ error: "That did not save. Please try again." }, { status: 500 });
  } else {
    if (!row?.in_at) return NextResponse.json({ error: "Punch In first." }, { status: 409 });
    if (row.out_at) return NextResponse.json({ error: "Today's Punch Out is already recorded." }, { status: 409 });
    const { error } = await d.from("staff_attendance").update({ out_at: now, out_distance_m: dist }).eq("id", row.id);
    if (error) return NextResponse.json({ error: "That did not save. Please try again." }, { status: 500 });
  }

  return NextResponse.json({ ok: true, action, at: now, distance: dist });
}
