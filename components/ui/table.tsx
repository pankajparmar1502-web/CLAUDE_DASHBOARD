import * as React from "react";
import { cn } from "@/lib/utils";

const STICKY_FIRST = [
  "[&_td:first-child:not([colspan])]:sticky [&_td:first-child:not([colspan])]:left-0",
  "[&_td:first-child:not([colspan])]:z-10 [&_td:first-child:not([colspan])]:bg-white",
  "[&_td:first-child:not([colspan])]:border-r [&_td:first-child:not([colspan])]:border-r-ink-100",
  "[&_th:first-child]:border-r [&_th:first-child]:border-r-ink-200",
  "[&_tr:hover>td:first-child:not([colspan])]:bg-brand-50/50",
  "[&_th:first-child]:sticky [&_th:first-child]:left-0 [&_th:first-child]:z-20",
].join(" ");

/**
 * Dispatch tables are wide by nature — an order row carries a platform, a firm,
 * an AWB, a SKU, a quantity and a date, and dropping any of them would make the
 * table less useful rather than more. So on a phone the table keeps its columns
 * and scrolls sideways, and three things make that bearable:
 *
 *   · it runs edge to edge, so the full screen width is column space;
 *   · the first column stays put while the rest slides under it, so the row
 *     being read is always identifiable;
 *   · cells are tighter below `sm`.
 *
 * `stickyFirst={false}` turns the pinned column off for a table whose first
 * column is not what identifies the row.
 */
export function TableWrap({
  className, stickyFirst = true, inset = false,
  ...p
}: React.HTMLAttributes<HTMLDivElement> & { stickyFirst?: boolean; inset?: boolean }) {
  return (
    <div
      className={cn(
        "scrollbar-thin overflow-x-auto border-ink-200 bg-white shadow-card",
        // Edge to edge on a phone so the whole screen width is column space —
        // unless the table sits inside a card that already has its own padding.
        inset ? "rounded-card border" : "-mx-4 border-y sm:mx-0 sm:rounded-card sm:border-x",
        stickyFirst && STICKY_FIRST,
        className,
      )}
      {...p}
    />
  );
}

export function Table({ className, ...p }: React.TableHTMLAttributes<HTMLTableElement>) {
  // Separated borders, not collapsed: a sticky cell loses its border under
  // `border-collapse: collapse`, and every cell border here is its own anyway.
  return <table className={cn("w-full min-w-full border-separate border-spacing-0 text-left text-[12px] sm:text-[13px]", className)} {...p} />;
}

/**
 * Headings stay small, upper case and quiet. On a dense operational table the
 * figures are what should carry weight, not the words above them.
 */
export function Th({ className, ...p }: React.ThHTMLAttributes<HTMLTableCellElement>) {
  return (
    <th
      className={cn(
        "sticky top-0 z-10 whitespace-nowrap border-b border-ink-200 bg-ink-50 px-3 py-2.5 sm:px-4 sm:py-3",
        "text-[10px] font-semibold uppercase tracking-[0.07em] text-ink-500 sm:text-[11px]",
        className,
      )}
      {...p}
    />
  );
}

export function Td({ className, ...p }: React.TdHTMLAttributes<HTMLTableCellElement>) {
  return (
    <td
      className={cn("border-b border-ink-100 px-3 py-2.5 align-top text-ink-800 sm:px-4 sm:py-3", className)}
      {...p}
    />
  );
}

export function Tr({ className, ...p }: React.HTMLAttributes<HTMLTableRowElement>) {
  return <tr className={cn("transition-colors duration-100 last:[&>td]:border-b-0 hover:bg-brand-50/50", className)} {...p} />;
}

export function Empty({ children = "Nothing to show here yet.", colSpan }: { children?: React.ReactNode; colSpan: number }) {
  return (
    <tr>
      <td colSpan={colSpan} className="px-4 py-12 text-sm text-ink-500 sm:py-16">
        {/* Pinned to the left edge, so the message is readable even when the
            table is far wider than the screen. */}
        <div className="sticky left-0 sm:text-center">{children}</div>
      </td>
    </tr>
  );
}
