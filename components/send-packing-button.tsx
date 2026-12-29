"use client";
import { useState } from "react";
import { Send } from "lucide-react";
import { Button } from "@/components/ui/button";

type Reply = {
  ok?: boolean; error?: string; summary?: string; day?: string;
  sent?: string[]; noChat?: string[]; unassigned?: string[];
};

/**
 * Send the packing list to the packers, now.
 *
 * The sync does this by itself when it brings new orders in. By mid-morning
 * the folder is usually already read, so a second sync finds nothing new and
 * sends nothing — which looked like the feature was broken. This is the way to
 * send it anyway, and to re-send after a correction.
 */
export function SendPackingButton({ day }: { day: string }) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  async function run() {
    setBusy(true);
    setMessage("Sending…");
    try {
      const res = await fetch("/api/packing/send", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ day }),
      });
      const body = (await res.json()) as Reply;
      if (!res.ok || body.error) throw new Error(body.error || "Could not send");
      setMessage(body.summary ?? "Sent");
    } catch (e) {
      setMessage(e instanceof Error ? e.message : "Could not send");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex items-center gap-2">
      {message ? (
        <span className="max-w-96 truncate text-[11px] text-ink-500" title={message}>{message}</span>
      ) : null}
      <Button onClick={run} disabled={busy}>
        <Send className="h-4 w-4" strokeWidth={2} />
        {busy ? "Sending…" : "Send packing list"}
      </Button>
    </div>
  );
}
