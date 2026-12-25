import { NextResponse } from "next/server";
import { getStaff } from "@/lib/auth";
import { getMe, setWebhook, telegramLastError, telegramReady, webhookInfo, webhookSecret } from "@/lib/telegram";

export const dynamic = "force-dynamic";

/**
 * Pointing Telegram at this app. Pressed once from Settings, and again only
 * if the address changes.
 *
 * Telegram will not call an address it has not been told about, so until this
 * runs the bot receives nothing — a silent bot is almost always this step
 * being skipped.
 */
export async function POST(request: Request) {
  const staff = await getStaff();
  if (!staff?.role) return NextResponse.json({ error: "Staff access required." }, { status: 403 });

  if (!telegramReady()) {
    console.log("telegram setup: no bot token in this deployment");
    return NextResponse.json(
      { error: "TELEGRAM_BOT_TOKEN is not set in Vercel yet." },
      { status: 400 },
    );
  }

  // Vercel terminates TLS ahead of the function, so the forwarded host is
  // the address Telegram has to call — not whatever this request arrived as.
  const host = request.headers.get("x-forwarded-host") ?? new URL(request.url).host;
  const target = `https://${host}/api/telegram`;
  console.log(`telegram setup: pointing at ${target}, secret ${webhookSecret().length} chars`);
  const done = await setWebhook(target, webhookSecret());
  if (!done) {
    return NextResponse.json(
      { error: `Telegram refused: ${telegramLastError() || "no reason given"}` },
      { status: 400 },
    );
  }

  const [me, info] = await Promise.all([getMe(), webhookInfo()]);
  console.log(`telegram setup: done, bot @${me?.username ?? "?"}, url ${info?.url ?? "(none)"}`);
  return NextResponse.json({
    ok: true,
    username: me?.username ?? null,
    url: info?.url ?? null,
    lastError: info?.last_error_message ?? null,
  });
}

export async function GET() {
  const staff = await getStaff();
  if (!staff?.role) return NextResponse.json({ error: "Staff access required." }, { status: 403 });
  if (!telegramReady()) return NextResponse.json({ ready: false });

  const [me, info] = await Promise.all([getMe(), webhookInfo()]);
  return NextResponse.json({
    ready: true,
    username: me?.username ?? null,
    url: info?.url ?? null,
    pending: info?.pending_update_count ?? 0,
    lastError: info?.last_error_message ?? null,
  });
}
