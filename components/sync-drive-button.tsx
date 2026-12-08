"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";

/** Drive sync is manual only - it never runs on a timer or in the background. */
export function SyncDriveButton({ label = "Sync now" }: { label?: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [, startTransition] = useTransition();

  async function run() {
    setBusy(true);
    setMessage(null);
    try {
      const res = await fetch("/api/sync/drive", { method: "POST" });
      const body = (await res.json()) as { ok?: boolean; summary?: string; error?: string };
      if (!res.ok || body.error) throw new Error(body.error || "Sync failed");
      setMessage(body.summary ?? "Done");
      startTransition(() => router.refresh());
    } catch (e) {
      setMessage(e instanceof Error ? e.message : "Sync failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex items-center gap-2">
      {message ? <span className="max-w-60 truncate text-[11px] text-ink-500" title={message}>{message}</span> : null}
      <Button variant="primary" onClick={run} disabled={busy}>
        <RefreshCw className={busy ? "h-4 w-4 animate-spin" : "h-4 w-4"} strokeWidth={2} />
        {busy ? "Syncing…" : label}
      </Button>
    </div>
  );
}
