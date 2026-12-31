"use client";

import { useState, useTransition } from "react";
import { Check } from "lucide-react";
import { count } from "@/lib/utils";
import { prettyDay } from "@/lib/ist";
import { markPickedUp } from "./actions";

export type Waiting = {
  id: string;
  order_number: string | null;
  courier: string | null;
  marketplace: string | null;
  order_count: number | null;
  dispatch_day: string | null;
  reported_by: string | null;
  reported_at: string;
};

/** What one row is waiting on: a courier's whole load, or a single parcel. */
const describe = (w: Waiting) =>
  w.courier
    ? `${w.marketplace ?? ""} ${w.courier}`.trim()
    : (w.order_number ?? "—");

export function NotPicked({ rows }: { rows: Waiting[] }) {
  const [busy, startTransition] = useTransition();
  const [done, setDone] = useState<string[]>([]);
  const left = rows.filter((w) => !done.includes(w.id));

  // Parcels count by what each row stands for: a courier's load is many.
  const parcels = left.reduce((n, w) => n + (w.courier ? (w.order_count ?? 0) : 1), 0);
  if (!left.length) return null;

  const clear = (id: string) =>
    startTransition(async () => {
      const res = await markPickedUp(id);
      if (res.ok) setDone((d) => [...d, id]);
    });

  return (
    <div className="mt-3 rounded-md border border-warn/40 bg-warn-bg/40 p-3.5">
      <div className="flex items-center gap-2">
        <span className="h-2 w-2 rounded-full bg-warn" />
        <span className="text-[11px] font-semibold uppercase tracking-[0.07em] text-ink-600">
          Not picked up &middot; still in the godown
        </span>
      </div>
      <div className="mt-1.5 text-[26px] font-semibold leading-none tabular text-warn">
        {count(parcels)}
      </div>

      <ul className="mt-2.5 divide-y divide-warn/20">
        {left.map((w) => (
          <li key={w.id} className="flex items-center gap-3 py-1.5">
            <div className="min-w-0 flex-1">
              <div className="truncate text-[12.5px] font-medium text-ink-800">
                {describe(w)}
                {w.courier && w.order_count ? (
                  <span className="font-normal text-ink-600">
                    {" "}&middot; {count(w.order_count)} parcels
                  </span>
                ) : null}
              </div>
              <div className="text-[11px] text-ink-500">
                {w.dispatch_day ? prettyDay(w.dispatch_day) : prettyDay(w.reported_at.slice(0, 10))}
                {w.reported_by ? ` · ${w.reported_by}` : ""}
              </div>
            </div>
            <button
              type="button"
              onClick={() => clear(w.id)}
              disabled={busy}
              className="shrink-0 rounded-md border border-ink-200 bg-white px-2 py-1 text-[11.5px] font-medium text-ink-700 transition-colors hover:border-ink-300 hover:bg-ink-50 disabled:opacity-50"
            >
              <Check className="mr-1 inline h-3.5 w-3.5" strokeWidth={2} />
              Picked up
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
