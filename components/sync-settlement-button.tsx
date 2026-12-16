"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";

type Reply = {
  ok?: boolean; error?: string; remaining?: number;
  files?: number; lines?: number; duplicates?: number; failed?: number;
};

/**
 * Re-read every settlement file in PAYMENT DATA.
 *
 * Each request takes a few files and says how many are still waiting, so this
 * keeps calling until the folder is caught up. There are a few hundred files,
 * so the first full run takes a while and the running total is the only way to
 * see it is still moving.
 */
export function SyncSettlementButton({ label = "Re-read payment files" }: { label?: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [, startTransition] = useTransition();

  async function run() {
    setBusy(true);
    setMessage("Reading PAYMENT DATA…");
    let files = 0, lines = 0, duplicates = 0, failed = 0;
    try {
      // A ceiling on rounds: enough for the whole folder, but it cannot spin
      // forever if a file keeps coming back unread.
      for (let round = 0; round < 300; round++) {
        const res = await fetch("/api/sync/settlement", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ budget: 6 }),
        });
        const body = (await res.json()) as Reply;
        if (!res.ok || body.error) throw new Error(body.error || "Re-read failed");
        files += body.files ?? 0;
        lines += body.lines ?? 0;
        duplicates += body.duplicates ?? 0;
        failed += body.failed ?? 0;
        const left = body.remaining ?? 0;
        const sofar = `${files} files, ${lines} lines`
          + (duplicates ? `, ${duplicates} duplicates dropped` : "")
          + (failed ? `, ${failed} failed` : "");
        setMessage(left ? `${sofar} — ${left} still waiting` : sofar);
        if (!left) break;
        if (!body.files && !body.failed) break; // nothing moved; stop rather than loop
      }
      startTransition(() => router.refresh());
    } catch (e) {
      setMessage(e instanceof Error ? e.message : "Re-read failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button variant="primary" onClick={run} disabled={busy}>
        <RefreshCw className={busy ? "h-4 w-4 animate-spin" : "h-4 w-4"} strokeWidth={2} />
        {busy ? "Reading…" : label}
      </Button>
      {message ? <span className="max-w-96 truncate text-[11px] text-ink-500" title={message}>{message}</span> : null}
    </div>
  );
}
