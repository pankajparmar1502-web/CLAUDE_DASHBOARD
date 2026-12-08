"use client";
import { useState } from "react";
import { Link2, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";

export function DriveCard({ isAdmin, email, connectedAt, rootFolder }: {
  isAdmin: boolean; email: string | null; connectedAt: string | null; rootFolder: string;
}) {
  const [going, setGoing] = useState(false);

  return (
    <div className="space-y-4">
      <dl className="divide-y divide-ink-100 text-[13px]">
        <div className="flex items-center justify-between gap-4 py-2">
          <dt className="text-ink-600">Drive root folder</dt>
          <dd className="sku">{rootFolder}</dd>
        </div>
        <div className="flex items-center justify-between gap-4 py-2">
          <dt className="text-ink-600">Google account</dt>
          <dd className="text-ink-900">{email ?? "—"}</dd>
        </div>
        <div className="flex items-center justify-between gap-4 py-2">
          <dt className="text-ink-600">Connected</dt>
          <dd className="text-ink-900">{connectedAt ?? "—"}</dd>
        </div>
        <div className="flex items-center justify-between gap-4 py-2">
          <dt className="text-ink-600">Access</dt>
          <dd className="text-ink-900">Read only</dd>
        </div>
      </dl>

      {isAdmin ? (
        <>
          <Button
            variant={email ? "outline" : "primary"}
            onClick={() => { setGoing(true); window.location.href = "/api/google/start"; }}
            disabled={going}
          >
            {email ? <RefreshCw className="h-4 w-4" strokeWidth={2} /> : <Link2 className="h-4 w-4" strokeWidth={2} />}
            {going ? "Opening Google…" : email ? "Reconnect Google Drive" : "Connect Google Drive"}
          </Button>
          <p className="text-xs leading-relaxed text-ink-500">
            You will be asked to sign in with the Google account that owns ORDER DATA, PAYMENT DATA and
            PRODUCT IMAGE. Google shows an &ldquo;unverified app&rdquo; warning for an app only you use &mdash;
            choose Advanced, then continue. The app reads these folders and can never change or delete anything.
          </p>
        </>
      ) : (
        <p className="text-xs text-ink-500">Only an administrator can change this connection.</p>
      )}
    </div>
  );
}
