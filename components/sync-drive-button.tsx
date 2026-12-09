"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";

type Reply = {
  ok?: boolean; summary?: string; error?: string; remaining?: number;
  processed?: number; failed?: number; orders?: number; errors?: string[];
};

/**
 * Drive sync is manual only — it never runs on a timer or in the background.
 *
 * Each request reads a batch of PDFs and says how many are still waiting, so
 * this keeps going until the folder is caught up and shows the running total
 * while it works.
 */
export function SyncDriveButton({ label = "Sync now" }: { label?: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [, startTransition] = useTransition();

  async function run() {
    setBusy(true);
    setMessage("Reading Drive…");
    let files = 0, orders = 0, failed = 0;
    try {
      // A generous ceiling on rounds: enough for a first full load, but it
      // cannot spin forever if a file keeps coming back unread.
      for (let round = 0; round < 200; round++) {
        const res = await fetch("/api/sync/drive", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ budget: 8 }),
        });
        const body = (await res.json()) as Reply;
        if (!res.ok || body.error) throw new Error(body.error || "Sync failed");
        files += body.processed ?? 0;
        orders += body.orders ?? 0;
        failed += body.failed ?? 0;
        const left = body.remaining ?? 0;
        setMessage(left
          ? `${files} files, ${orders} orders — ${left} still waiting`
          : `${files} files, ${orders} orders${failed ? `, ${failed} failed` : ""}`);
        if (!left) break;
        if (!body.processed && !body.failed) break; // nothing moved; stop rather than loop
      }
      startTransition(() => router.refresh());
    } catch (e) {
      setMessage(e instanceof Error ? e.message : "Sync failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex items-center gap-2">
      {message ? <span className="max-w-72 truncate text-[11px] text-ink-500" title={message}>{message}</span> : null}
      <Button variant="primary" onClick={run} disabled={busy}>
        <RefreshCw className={busy ? "h-4 w-4 animate-spin" : "h-4 w-4"} strokeWidth={2} />
        {busy ? "Syncing…" : label}
      </Button>
    </div>
  );
}
