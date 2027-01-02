"use client";

import { useState, useTransition } from "react";
import { Card, CardBody, CardHeader, CardTitle } from "@/components/ui/card";
import { saveCategoryPath } from "./actions";

export type CategoryPath = { category: string; marketplace: string; path: string };

const MARKETPLACES = ["Meesho", "Flipkart", "Amazon"] as const;

/**
 * The browse branch each category belongs to on each marketplace.
 *
 * Whoever creates a listing needs this before anything else, and picking the
 * wrong branch is expensive twice over: shoppers cannot find the product, and
 * the fee slab follows the branch. Kept here so it is copied, not remembered.
 */
export function CategoryPaths({ categories, paths }: {
  categories: string[]; paths: CategoryPath[];
}) {
  const [busy, startTransition] = useTransition();
  const [note, setNote] = useState<string | null>(null);
  const [edits, setEdits] = useState<Record<string, string>>({});

  const key = (c: string, m: string) => `${c}|${m}`;
  const saved = new Map(paths.map((p) => [key(p.category, p.marketplace), p.path]));
  const valueOf = (c: string, m: string) => edits[key(c, m)] ?? saved.get(key(c, m)) ?? "";

  const save = (c: string, m: string) =>
    startTransition(async () => {
      const res = await saveCategoryPath(c, m, valueOf(c, m));
      setNote(res.message);
      if (res.ok) setEdits((e) => { const n = { ...e }; delete n[key(c, m)]; return n; });
    });

  return (
    <Card className="mb-4">
      <CardHeader>
        <CardTitle>Marketplace category paths</CardTitle>
        <p className="mt-1 text-[12px] text-ink-500">
          The branch to pick when creating a listing. One per category, per marketplace.
        </p>
      </CardHeader>
      <CardBody className="space-y-3">
        {note ? <p className="text-[12px] text-ink-600">{note}</p> : null}
        {categories.map((c) => (
          <div key={c}>
            <div className="text-[11px] font-semibold uppercase tracking-[0.07em] text-ink-500">{c}</div>
            <div className="mt-1 grid gap-2 sm:grid-cols-3">
              {MARKETPLACES.map((m) => {
                const dirty = edits[key(c, m)] !== undefined
                  && edits[key(c, m)] !== (saved.get(key(c, m)) ?? "");
                return (
                  <div key={m} className="flex items-center gap-1.5">
                    <span className="w-16 shrink-0 text-[11.5px] text-ink-500">{m}</span>
                    <input
                      value={valueOf(c, m)}
                      onChange={(e) => setEdits((x) => ({ ...x, [key(c, m)]: e.target.value }))}
                      onKeyDown={(e) => { if (e.key === "Enter" && dirty) save(c, m); }}
                      placeholder="Not set"
                      className="min-w-0 flex-1 rounded-md border border-ink-200 bg-white px-2 py-1 text-[12px] text-ink-800 placeholder:text-ink-300 focus:border-brand-400 focus:outline-none"
                    />
                    {dirty ? (
                      <button type="button" onClick={() => save(c, m)} disabled={busy}
                        className="shrink-0 rounded-md bg-brand-700 px-2 py-1 text-[11.5px] font-medium text-white disabled:opacity-50">
                        Save
                      </button>
                    ) : null}
                  </div>
                );
              })}
            </div>
          </div>
        ))}
      </CardBody>
    </Card>
  );
}
