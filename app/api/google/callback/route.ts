import { NextResponse, type NextRequest } from "next/server";
import { getStaff } from "@/lib/auth";
import { exchangeCode, saveConnection, whoAmI } from "@/lib/google";

export const dynamic = "force-dynamic";

const back = (request: NextRequest, params: Record<string, string>) =>
  NextResponse.redirect(new URL(`/settings?${new URLSearchParams(params).toString()}`, request.url));

/** Step two: Google sends the code back here, and we store the refresh token. */
export async function GET(request: NextRequest) {
  const staff = await getStaff();
  if (!staff?.isAdmin) return back(request, { drive: "forbidden" });

  const url = request.nextUrl;
  const error = url.searchParams.get("error");
  if (error) return back(request, { drive: "error", message: error === "access_denied" ? "You cancelled the Google consent screen." : error });

  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  const expected = request.cookies.get("google_oauth_state")?.value;
  if (!code) return back(request, { drive: "error", message: "Google did not return an authorisation code." });
  if (!state || !expected || state !== expected) {
    return back(request, { drive: "error", message: "That sign-in did not start here. Press Connect Google Drive again." });
  }

  try {
    const redirectUri = new URL("/api/google/callback", url.origin).toString();
    const tokens = await exchangeCode(code, redirectUri);
    if (!tokens.refresh_token) {
      return back(request, {
        drive: "error",
        message: "Google did not send a refresh token. Remove the app at myaccount.google.com/permissions, then connect again.",
      });
    }
    const email = tokens.access_token ? await whoAmI(tokens.access_token) : null;
    await saveConnection(tokens.refresh_token, email);
    const response = back(request, { drive: "connected" });
    response.cookies.delete("google_oauth_state");
    return response;
  } catch (e) {
    return back(request, { drive: "error", message: e instanceof Error ? e.message : "Could not complete the Google connection." });
  }
}
