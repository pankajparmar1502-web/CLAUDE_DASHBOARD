"use client";
import { useMemo, useState } from "react";
import { ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";
import { groupByProduct, productCount, type ProductGroup } from "@/lib/product-groups";

/** Grouping state for one table: the folded rows, which are open, and the toggle. */
export function useProductGroups<T>(
  rows: T[],
  productOf: (row: T) => string | null,
  idOf: (row: T) => string,
  all: T[] = rows,
) {
  const [grouped, setGrouped] = useState(true);
  const [open, setOpen] = useState<Set<string>>(new Set());
  const groups = useMemo(
    () => groupByProduct(rows, productOf, idOf, grouped),
    [rows, productOf, idOf, grouped],
  );
  const products = useMemo(() => productCount(all, productOf, idOf), [all, productOf, idOf]);
  return {
    groups, grouped, setGrouped, products,
    isOpen: (p: string) => open.has(p),
    toggle: (p: string) => setOpen((prev) => {
      const next = new Set(prev);
      if (!next.delete(p)) next.add(p);
      return next;
    }),
  };
}

/** The parent row's first cell: the product name, how many sizes, and the twist. */
export function ProductName({ product, sizes, open, onToggle }: {
  product: string; sizes: number; open: boolean; onToggle: () => void;
}) {
  return (
    <button onClick={onToggle} className="flex items-center gap-1.5 text-left" aria-expanded={open}>
      <ChevronRight
        className={cn("h-3.5 w-3.5 shrink-0 text-ink-400 transition-transform", open && "rotate-90")}
        strokeWidth={2.5}
      />
      <span className="sku font-medium">{product}</span>
      <span className="rounded-full bg-ink-100 px-2 py-0.5 text-[10px] font-medium text-ink-600">
        {sizes} sizes
      </span>
    </button>
  );
}

/** Stands in for a figure that belongs to a size, not to the product. */
export function PerSize() {
  return <span className="text-[11px] text-ink-400">per size</span>;
}

export type { ProductGroup };
