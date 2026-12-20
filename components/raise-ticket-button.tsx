"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Check, CircleAlert, Ticket } from "lucide-react";
import { raiseTicket } from "@/lib/ticket-actions";

/**
 * Record a ticket, from wherever the problem was noticed.
 *
 * The wording is written where the problem is found - an overcharged fee knows
 * its own figures, a risky order knows its own reasons - so this takes the
 * finished text rather than asking for it again. What it adds is the note that
 * we raised it, which is the part that is otherwise forgotten.
 */
export function RaiseTicketButton({
  platform, seller, issue, note, orderNumber, kind, courier, label = "Raise ticket", done,
}: {
  platform: string; seller: string; issue: string; note: string;
  orderNumber: string; kind: string; courier?: string; label?: string; done?: boolean;
}) {
  const router = useRouter();
  const [, startTransition] = useTransition();
  const [state, setState] = useState<"idle" | "busy" | "ok" | "no">(done ? "ok" : "idle");
  const [why, setWhy] = useState<string | null>(null);

  if (state === "ok") {
    return (
      <span className="inline-flex items-center gap-1 rounded-input border border-brand-400 bg-brand-50 px-2 py-0.5 text-[12px] text-ok">
        <Check className="h-3.5 w-3.5" strokeWidth={2} />Raised
      </span>
    );
  }

  return (
    <span className="inline-flex items-center gap-1.5">
      <button
        type="button" disabled={state === "busy"}
        onClick={async () => {
          setState("busy"); setWhy(null);
          const r = await raiseTicket({ platform, seller, issue, note, orderNumber, kind, courier });
          if (r.ok) {
            setState("ok");
            startTransition(() => router.refresh());
          } else {
            setState("no"); setWhy(r.message);
          }
        }}
        className="inline-flex items-center gap-1 rounded-input border border-ink-200 px-2 py-0.5 text-[12px] text-ink-600 transition-colors hover:border-ink-300 disabled:opacity-60"
      >
        <Ticket className="h-3.5 w-3.5" strokeWidth={1.75} />
        {state === "busy" ? "Saving…" : label}
      </button>
      {why ? (
        <span className="inline-flex items-center gap-1 text-[11px] text-danger">
          <CircleAlert className="h-3.5 w-3.5" strokeWidth={1.75} />{why}
        </span>
      ) : null}
    </span>
  );
}
