import { NextResponse } from "next/server";
import { getStaff } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Manual Drive sync. It never runs on a timer - a person presses the button.
 * The reader itself lands in the next build step; for now this confirms the
 * Google connection so the button always reports something true.
 */
export async function POST() {
  const staff = await getStaff();
  if (!staff?.role) return NextResponse.json({ error: "Staff access required." }, { status: 403 });

  // google_oauth is service-role only, so this read never goes through the browser client.
  const admin = createAdminClient();
  const { data } = await admin.from("google_oauth").select("connected_email").eq("id", 1).maybeSingle();
  const oauth = data as { connected_email: string | null } | null;

  if (!oauth?.connected_email) {
    return NextResponse.json(
      { error: "Google Drive is not connected yet. Open Settings and press Connect Google Drive." },
      { status: 400 },
    );
  }
  return NextResponse.json({ ok: true, summary: "Connected as " + oauth.connected_email + ". Reader lands in the next step." });
}
