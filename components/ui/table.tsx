import * as React from "react";
import { cn } from "@/lib/utils";

export function TableWrap({ className, ...p }: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn("scrollbar-thin overflow-x-auto rounded-card border border-ink-200 bg-white", className)} {...p} />;
}
export function Table({ className, ...p }: React.TableHTMLAttributes<HTMLTableElement>) {
  return <table className={cn("w-full min-w-full text-left text-[13px]", className)} {...p} />;
}
export function Th({ className, ...p }: React.ThHTMLAttributes<HTMLTableCellElement>) {
  return <th className={cn("sticky top-0 z-10 whitespace-nowrap border-b border-ink-200 bg-ink-100/80 px-3 py-2.5 text-[11px] font-semibold uppercase tracking-[0.05em] text-ink-600 backdrop-blur", className)} {...p} />;
}
export function Td({ className, ...p }: React.TdHTMLAttributes<HTMLTableCellElement>) {
  return <td className={cn("border-b border-ink-100 px-3 py-2.5 align-top text-ink-800", className)} {...p} />;
}
export function Tr({ className, ...p }: React.HTMLAttributes<HTMLTableRowElement>) {
  return <tr className={cn("hover:bg-ink-50/70", className)} {...p} />;
}
export function Empty({ children = "Nothing to show here yet.", colSpan }: { children?: React.ReactNode; colSpan: number }) {
  return (
    <tr>
      <td colSpan={colSpan} className="px-3 py-12 text-center text-sm text-ink-500">{children}</td>
    </tr>
  );
}
