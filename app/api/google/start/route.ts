import { NextResponse, type NextRequest } from "next/server";
import { getStaff } from "@/lib/auth";
import { consentUrl } from "@/lib/google";

export const dynamic = "force-dynamic";

/** Step one of connecting Drive: send the admin to Google's consent screen. */
export async function GET(request: NextRequest) {
  const staff = await getStaff();
  if (!staff?.isAdmin) {
    return NextResponse.redirect(new URL("/settings?drive=forbidden", request.url));
  }

  const state = crypto.randomUUID();
  const redirectUri = new URL("/api/google/callback", request.nextUrl.origin).toString();

  let url: string;
  try {
    url = consentUrl(redirectUri, state);
  } catch (e) {
    const message = e instanceof Error ? e.message : "Google is not configured.";
    return NextResponse.redirect(new URL(`/settings?drive=error&message=${encodeURIComponent(message)}`, request.url));
  }

  const response = NextResponse.redirect(url);
  // Short-lived, same-site cookie so the callback can prove the round trip is ours.
  response.cookies.set("google_oauth_state", state, {
    httpOnly: true, secure: true, sameSite: "lax", path: "/", maxAge: 600,
  });
  return response;
}
