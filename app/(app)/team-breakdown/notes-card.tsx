"use client";
import { useMemo, useState } from "react";
import { ChevronDown, NotebookPen } from "lucide-react";
import { Card, CardBody, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { TEAM } from "@/lib/team";
import { istToday, prettyDay } from "@/lib/ist";

export type DailyNote = {
  id: string; member: string; work_date: string; note: string; created_at: string;
};

/**
 * What the team said about their own days.
 *
 * Grouped by day rather than by person: the question being asked is "what
 * happened yesterday", and who was silent is as much a part of the answer as
 * what the others wrote.
 */
export function NotesCard({ notes }: { notes: DailyNote[] }) {
  const [openDay, setOpenDay] = useState<string | null>(istToday());

  const days = useMemo(() => {
    const m = new Map<string, DailyNote[]>();
    for (const n of notes) m.set(n.work_date, [...(m.get(n.work_date) ?? []), n]);
    return [...m.entries()].sort((a, b) => b[0].localeCompare(a[0])).slice(0, 14);
  }, [notes]);

  const label = (member: string) => TEAM.find((t) => t.key === member)?.label ?? member;

  return (
    <Card className="mb-4">
      <CardHeader>
        <div className="min-w-0">
          <CardTitle>
            <NotebookPen className="mr-1.5 inline h-4 w-4 text-brand-700" strokeWidth={1.75} /> Daily notes
          </CardTitle>
          <p className="mt-1 text-[12px] text-ink-500">
            What each person wrote about their own day, asked for every evening
          </p>
        </div>
      </CardHeader>

      <CardBody className="pt-0">
        {days.length ? (
          <div className="overflow-hidden rounded-card border border-ink-200">
            {days.map(([day, list]) => {
              const wrote = new Set(list.map((n) => n.member));
              const silent = TEAM.filter((t) => !wrote.has(t.key));
              const expanded = openDay === day;

              return (
                <div key={day} className="border-t border-ink-100 first:border-t-0">
                  <button
                    type="button"
                    onClick={() => setOpenDay(expanded ? null : day)}
                    className="flex w-full items-center gap-2 px-3 py-2.5 text-left hover:bg-ink-50"
                  >
                    <ChevronDown
                      className={`h-4 w-4 shrink-0 text-ink-400 transition-transform ${expanded ? "rotate-180" : ""}`}
                      strokeWidth={2}
                    />
                    <span className="flex-1 text-[13px] text-ink-900">
                      {prettyDay(day)}{day === istToday() ? " · today" : ""}
                    </span>
                    <Badge tone="ok">{wrote.size} wrote</Badge>
                    {silent.length ? <Badge tone="neutral">{silent.length} silent</Badge> : null}
                  </button>

                  {expanded ? (
                    <div className="space-y-2.5 bg-ink-50 px-3 pb-3 pt-1">
                      {[...wrote].map((member) => (
                        <div key={member}>
                          <div className="text-[11px] font-semibold uppercase tracking-[0.07em] text-ink-500">
                            {label(member)}
                          </div>
                          {list.filter((n) => n.member === member).map((n) => (
                            <p key={n.id} className="whitespace-pre-wrap text-[12.5px] leading-relaxed text-ink-700">
                              {n.note}
                            </p>
                          ))}
                        </div>
                      ))}
                      {silent.length ? (
                        <p className="text-[12px] text-ink-500">
                          Nothing from {silent.map((t) => t.label).join(", ")}
                        </p>
                      ) : null}
                    </div>
                  ) : null}
                </div>
              );
            })}
          </div>
        ) : (
          <p className="text-[12.5px] text-ink-500">
            No notes yet. The bot asks everyone each evening at 6:00; whatever they write back lands here.
          </p>
        )}
      </CardBody>
    </Card>
  );
}
