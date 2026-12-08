import * as React from "react";
import { cn } from "@/lib/utils";

type Tone = "neutral" | "ok" | "warn" | "danger" | "brand";
const TONES: Record<Tone, string> = {
  neutral: "bg-ink-100 text-ink-700 border-ink-200",
  ok: "bg-ok-bg text-ok border-brand-200",
  warn: "bg-warn-bg text-warn border-amber-200",
  danger: "bg-danger-bg text-danger border-orange-200",
  brand: "bg-brand-700 text-white border-transparent",
};

export function Badge({ tone = "neutral", className, ...p }: React.HTMLAttributes<HTMLSpanElement> & { tone?: Tone }) {
  return (
    <span
      className={cn("inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium whitespace-nowrap", TONES[tone], className)}
      {...p}
    />
  );
}

/** GREEN / YELLOW / RED, in the wording the team uses. Advisory only. */
export function RiskBadge({ level }: { level: string | null | undefined }) {
  const l = (level ?? "GREEN").toUpperCase();
  if (l === "RED") return <Badge tone="danger">High risk &middot; manual review</Badge>;
  if (l === "YELLOW") return <Badge tone="warn">Review</Badge>;
  return <Badge tone="ok">Normal</Badge>;
}
