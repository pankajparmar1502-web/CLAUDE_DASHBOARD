import Link from "next/link";
import { AlertTriangle, RefreshCw } from "lucide-react";

/**
 * Google phrases a dead connection as "Token has been expired or revoked",
 * which says nothing about what to do next. An OAuth app still in Testing has
 * its refresh token killed by Google after seven days, and that is far and away
 * the most common reason sync stops here, so the banner names the cause and puts
 * the fix one click away. Anything else is shown as Google worded it.
 */
const EXPIRED = /token has been expired or revoked|invalid_grant|not connected/i;

export function DriveErrorBanner({ error, isAdmin }: { error: string; isAdmin: boolean }) {
  const expired = EXPIRED.test(error);

  return (
    <div className="mb-4 rounded-card border border-orange-200 bg-danger-bg px-4 py-3.5 text-[13px] text-danger">
      <div className="flex items-start gap-3">
        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={2} />
        <div className="min-w-0 flex-1">
          {expired ? (
            <>
              <p className="font-semibold">Google Drive connection has expired — nothing new is syncing.</p>
              <p className="mt-1 text-ink-700">
                Google ends the connection after seven days while the app is still in Testing.
                {isAdmin
                  ? " Reconnect below, then press Sync now. To stop this happening every week, publish the app in Google Cloud Console."
                  : " An administrator needs to reconnect it in Settings."}
              </p>
            </>
          ) : (
            <p>
              <span className="font-semibold">Last Drive sync reported a problem:</span> {error}
            </p>
          )}
        </div>
        {expired && isAdmin ? (
          <Link
            href="/api/google/start"
            className="inline-flex shrink-0 items-center gap-1.5 rounded-input bg-danger px-3 py-1.5 text-[13px] font-medium text-white transition-opacity hover:opacity-90"
          >
            <RefreshCw className="h-3.5 w-3.5" strokeWidth={2} /> Reconnect
          </Link>
        ) : null}
      </div>
    </div>
  );
}
