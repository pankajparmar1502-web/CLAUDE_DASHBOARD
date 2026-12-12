import * as React from "react";
import { cn } from "@/lib/utils";

type Tone = "neutral" | "ok" | "warn" | "danger" | "brand" | "accent";

const TONES: Record<Tone, string> = {
  neutral: "border-ink-200 bg-ink-100 text-ink-700",
  ok: "border-brand-200 bg-ok-bg text-ok",
  warn: "border-gold-line bg-warn-bg text-warn",
  danger: "border-danger/20 bg-danger-bg text-danger",
  brand: "border-transparent bg-brand-600 text-white",
  accent: "border-gold-line bg-gold-soft text-[#7d5c10]",
};

export function Badge({ tone = "neutral", className, ...p }: React.HTMLAttributes<HTMLSpanElement> & { tone?: Tone }) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 whitespace-nowrap rounded-full border px-2.5 py-0.5",
        "text-[11px] font-medium leading-5",
        TONES[tone], className,
      )}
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
