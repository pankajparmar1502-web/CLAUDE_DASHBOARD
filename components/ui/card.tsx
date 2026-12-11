import * as React from "react";
import { cn } from "@/lib/utils";

export function Card({ className, ...p }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn(
        "rounded-card border border-ink-200 bg-white shadow-card",
        "transition-shadow duration-200",
        className,
      )}
      {...p}
    />
  );
}

export function CardHeader({ className, ...p }: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn("flex items-center justify-between gap-3 border-b border-ink-200 px-5 py-3.5", className)} {...p} />;
}

export function CardTitle({ className, ...p }: React.HTMLAttributes<HTMLHeadingElement>) {
  return <h3 className={cn("text-[15px] font-semibold leading-tight text-ink-900", className)} {...p} />;
}

export function CardBody({ className, ...p }: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn("p-5", className)} {...p} />;
}

/**
 * The number tiles across the top of a screen.
 *
 * The label sits above the figure in small caps and the figure carries the
 * weight, so a row of these reads as a row of numbers rather than a row of
 * words. Tone colours the figure only — a tinted card would compete with the
 * charts underneath it.
 */
export function StatCard({ label, value, caption, tone = "default", className }: {
  label: string; value: React.ReactNode; caption?: React.ReactNode;
  tone?: "default" | "ok" | "warn" | "danger" | "accent"; className?: string;
}) {
  const valueTone =
    tone === "ok" ? "text-ok"
    : tone === "warn" ? "text-warn"
    : tone === "danger" ? "text-danger"
    : tone === "accent" ? "text-brand-600"
    : "text-ink-900";

  return (
    <Card className={cn("relative overflow-hidden px-5 py-4 hover:shadow-lift", className)}>
      {/* A hairline of colour marks a tile that wants attention, without tinting it. */}
      {tone !== "default" ? (
        <span
          aria-hidden
          className={cn(
            "absolute inset-y-0 left-0 w-[3px]",
            tone === "ok" ? "bg-brand-500" : tone === "warn" ? "bg-gold" : tone === "danger" ? "bg-danger" : "bg-brand-600",
          )}
        />
      ) : null}
      <div className="text-[11px] font-semibold uppercase tracking-[0.08em] text-ink-500">{label}</div>
      <div className={cn("tabular mt-2 text-[27px] font-semibold leading-none tracking-[-0.02em]", valueTone)}>{value}</div>
      {caption ? <div className="mt-2.5 text-xs leading-snug text-ink-500">{caption}</div> : null}
    </Card>
  );
}
