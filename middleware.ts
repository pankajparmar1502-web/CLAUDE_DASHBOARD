import { NextResponse, type NextRequest } from "next/server";
import { createServerClient } from "@supabase/ssr";

const PUBLIC = ["/login", "/punch", "/api/punch", "/api/google", "/no-access", "/reset-password"];

/**
 * Paths that must answer without a session, and only these — not what sits
 * under them.
 *
 * Telegram and Vercel's scheduler have no cookie, so a signed-in check would
 * send them to the login page and the call would never arrive. Both guard
 * themselves instead: the webhook checks Telegram's secret header, the
 * scheduler checks CRON_SECRET. /api/telegram/setup is deliberately absent —
 * that one is pressed by a person in a browser and stays behind the login.
 */
const PUBLIC_EXACT = ["/api/telegram", "/api/telegram/cron"];

type CookieRecord = { name: string; value: string; options?: Record<string, unknown> };
type CookieWriter = { set: (name: string, value: string, options?: Record<string, unknown>) => void };

export async function middleware(request: NextRequest) {
  let response = NextResponse.next({ request });

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll: () => request.cookies.getAll().map(({ name, value }) => ({ name, value })),
        setAll: (list: CookieRecord[]) => {
          for (const { name, value } of list) request.cookies.set(name, value);
          response = NextResponse.next({ request });
          const writer = response.cookies as unknown as CookieWriter;
          for (const { name, value, options } of list) writer.set(name, value, options);
        },
      },
    },
  );

  // Refreshes the auth cookie so every Server Component sees a live session.
  const { data: { user } } = await supabase.auth.getUser();
  const path = request.nextUrl.pathname;
  const isPublic = PUBLIC.some((p) => path === p || path.startsWith(p + "/"))
    || PUBLIC_EXACT.includes(path);

  if (!user && !isPublic) {
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    url.searchParams.set("next", path);
    return NextResponse.redirect(url);
  }
  if (user && path === "/login") {
    const url = request.nextUrl.clone();
    url.pathname = "/dashboard";
    url.search = "";
    return NextResponse.redirect(url);
  }
  return response;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)"],
};
