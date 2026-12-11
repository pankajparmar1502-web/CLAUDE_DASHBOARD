"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Images } from "lucide-react";
import { Button } from "@/components/ui/button";

type Reply = {
  ok?: boolean; error?: string;
  counts?: { added: number; updated: number; unchanged: number; missing: number };
  skus?: number; folders?: number;
  unreadFirms?: string[]; unknownFolders?: string[]; unknownFolderCount?: number;
};

/**
 * Re-read the product-photo folders in Drive for every SKU, so the photo
 * counts here catch up after photos are dropped into Drive. Manual only — it
 * never runs on a timer. Drive is read, never written: a photo that has gone
 * is marked missing here rather than deleted there.
 */
export function SyncPhotosButton({ label = "Sync Drive photos" }: { label?: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [detail, setDetail] = useState<string | null>(null);
  const [, startTransition] = useTransition();

  async function run() {
    setBusy(true);
    setMessage("Reading Drive…");
    setDetail(null);
    try {
      const res = await fetch("/api/listing-images/sync-all", { method: "POST" });
      const body = (await res.json()) as Reply;
      if (!res.ok || body.error) throw new Error(body.error || "Sync failed");
      const c = body.counts;
      setMessage(c
        ? `${c.added} new, ${c.updated} changed, ${c.unchanged} unchanged${c.missing ? `, ${c.missing} no longer in Drive` : ""}`
        : "Done.");
      const notes: string[] = [];
      if (body.folders) notes.push(`${body.folders} SKU folders read`);
      if (body.unknownFolderCount) {
        notes.push(`${body.unknownFolderCount} folder${body.unknownFolderCount === 1 ? "" : "s"} match no Master SKU${
          body.unknownFolders?.length ? `: ${body.unknownFolders.join(", ")}` : ""}`);
      }
      if (body.unreadFirms?.length) notes.push(`could not read: ${body.unreadFirms.join(", ")} — their photos left as they were`);
      setDetail(notes.join(" · ") || null);
      startTransition(() => router.refresh());
    } catch (e) {
      setMessage(e instanceof Error ? e.message : "Sync failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col items-end gap-1">
      <div className="flex items-center gap-2">
        {message ? <span className="max-w-80 truncate text-[11px] text-ink-500" title={message}>{message}</span> : null}
        <Button variant="outline" onClick={run} disabled={busy}>
          <Images className={busy ? "h-4 w-4 animate-pulse" : "h-4 w-4"} strokeWidth={2} />
          {busy ? "Reading Drive…" : label}
        </Button>
      </div>
      {detail ? <span className="max-w-[28rem] text-right text-[11px] leading-snug text-ink-500">{detail}</span> : null}
    </div>
  );
}
