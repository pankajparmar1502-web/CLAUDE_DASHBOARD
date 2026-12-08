import * as React from "react";
import { cn } from "@/lib/utils";

export function Card({ className, ...p }: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn("rounded-card border border-ink-200 bg-white shadow-[0_1px_2px_rgba(16,24,20,0.04)]", className)} {...p} />;
}
export function CardHeader({ className, ...p }: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn("flex items-center justify-between gap-3 border-b border-ink-200 px-4 py-3", className)} {...p} />;
}
export function CardTitle({ className, ...p }: React.HTMLAttributes<HTMLHeadingElement>) {
  return <h3 className={cn("text-[15px] font-semibold text-ink-900", className)} {...p} />;
}
export function CardBody({ className, ...p }: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn("p-4", className)} {...p} />;
}

/** The number tiles across the top of Dashboard and Reports. */
export function StatCard({ label, value, caption, tone = "default", className }: {
  label: string; value: React.ReactNode; caption?: React.ReactNode;
  tone?: "default" | "ok" | "warn" | "danger"; className?: string;
}) {
  const valueTone =
    tone === "ok" ? "text-ok" : tone === "warn" ? "text-warn" : tone === "danger" ? "text-danger" : "text-ink-900";
  return (
    <Card className={cn("px-4 py-3.5", className)}>
      <div className="text-[11px] font-semibold uppercase tracking-[0.07em] text-ink-500">{label}</div>
      <div className={cn("mt-1.5 text-[26px] font-semibold leading-none tabular", valueTone)}>{value}</div>
      {caption ? <div className="mt-2 text-xs leading-snug text-ink-500">{caption}</div> : null}
    </Card>
  );
}
