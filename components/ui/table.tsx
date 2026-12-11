import * as React from "react";
import { cn } from "@/lib/utils";

export function TableWrap({ className, ...p }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn("scrollbar-thin overflow-x-auto rounded-card border border-ink-200 bg-white shadow-card", className)}
      {...p}
    />
  );
}

export function Table({ className, ...p }: React.TableHTMLAttributes<HTMLTableElement>) {
  return <table className={cn("w-full min-w-full text-left text-[13px]", className)} {...p} />;
}

/**
 * Headings stay small, upper case and quiet. On a dense operational table the
 * figures are what should carry weight, not the words above them.
 */
export function Th({ className, ...p }: React.ThHTMLAttributes<HTMLTableCellElement>) {
  return (
    <th
      className={cn(
        "sticky top-0 z-10 whitespace-nowrap border-b border-ink-200 bg-ink-50/95 px-4 py-3",
        "text-[11px] font-semibold uppercase tracking-[0.07em] text-ink-500 backdrop-blur",
        className,
      )}
      {...p}
    />
  );
}

export function Td({ className, ...p }: React.TdHTMLAttributes<HTMLTableCellElement>) {
  return <td className={cn("border-b border-ink-100 px-4 py-3 align-top text-ink-800", className)} {...p} />;
}

export function Tr({ className, ...p }: React.HTMLAttributes<HTMLTableRowElement>) {
  return <tr className={cn("transition-colors duration-100 last:[&>td]:border-b-0 hover:bg-brand-50/50", className)} {...p} />;
}

export function Empty({ children = "Nothing to show here yet.", colSpan }: { children?: React.ReactNode; colSpan: number }) {
  return (
    <tr>
      <td colSpan={colSpan} className="px-4 py-16 text-center text-sm text-ink-500">{children}</td>
    </tr>
  );
}
