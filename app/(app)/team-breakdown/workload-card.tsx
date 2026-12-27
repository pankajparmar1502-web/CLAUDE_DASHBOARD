"use client";
import { useMemo, useState } from "react";
import { AlarmClock, ChevronDown, ListTodo, Ticket, Users } from "lucide-react";
import { Card, CardBody, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { TEAM, TICKET_OWNERS } from "@/lib/team";
import { istToday, prettyDay } from "@/lib/ist";
import { rupees } from "@/lib/utils";
import type { TicketRow } from "./tickets-card";
import type { TaskRow } from "./tasks-card";

/**
 * Who is carrying what, right now.
 *
 * The rest of this screen is organised by the kind of work — tickets here,
 * tasks there — which answers "what needs doing" but never "is Badal
 * drowning". This answers that, and opens on to the actual items so the
 * number is never something to be taken on trust.
 */
export function WorkloadCard({ tickets, tasks }: { tickets: TicketRow[]; tasks: TaskRow[] }) {
  const [open, setOpen] = useState<string | null>(null);
  const today = istToday();

  const rows = useMemo(() => {
    const open_ = tasks.filter((t) => t.status !== "Done" && t.status !== "Completed");

    return TEAM.map(({ key, label }) => {
      // A ticket belongs to whoever owns that kind of charge; a flagged order
      // only counts while it can still be reported.
      const mine = tickets.filter((t) => (TICKET_OWNERS[t.fee] ?? null) === key
        && !t.ticket && (t.kind !== "risk" || t.sameDay));
      const myTasks = open_.filter((t) => t.assigned_to === key);

      return {
        key, label,
        tickets: mine,
        money: mine.reduce((a, t) => a + (t.excess ?? 0), 0),
        tasks: myTasks,
        overdue: myTasks.filter((t) => t.due_date && t.due_date < today).length,
      };
    })
      .filter((r) => r.tickets.length || r.tasks.length)
      .sort((a, b) => (b.tickets.length + b.tasks.length) - (a.tickets.length + a.tasks.length));
  }, [tickets, tasks, today]);

  if (!rows.length) return null;

  return (
    <Card className="mb-4">
      <CardHeader>
        <div className="min-w-0">
          <CardTitle>
            <Users className="mr-1.5 inline h-4 w-4 text-brand-700" strokeWidth={1.75} /> Who has what
          </CardTitle>
          <p className="mt-1 text-[12px] text-ink-500">
            Open tickets and tasks, by person. Tap a name to see them.
          </p>
        </div>
      </CardHeader>

      <CardBody className="p-0">
        <div className="divide-y divide-ink-100">
          {rows.map((r) => {
            const expanded = open === r.key;
            return (
              <div key={r.key}>
                <button
                  type="button"
                  onClick={() => setOpen(expanded ? null : r.key)}
                  className="flex w-full flex-wrap items-center gap-2 px-5 py-3 text-left hover:bg-ink-50"
                >
                  <ChevronDown
                    className={`h-4 w-4 shrink-0 text-ink-400 transition-transform ${expanded ? "rotate-180" : ""}`}
                    strokeWidth={2}
                  />
                  <span className="w-24 shrink-0 text-[13px] font-medium text-ink-900">{r.label}</span>

                  {r.tickets.length ? (
                    <Badge tone="warn">
                      <Ticket className="h-3 w-3" strokeWidth={2} /> {r.tickets.length} to raise
                    </Badge>
                  ) : null}
                  {r.money ? <Badge tone="neutral">{rupees(r.money)} at stake</Badge> : null}
                  {r.tasks.length ? (
                    <Badge tone="brand">
                      <ListTodo className="h-3 w-3" strokeWidth={2} /> {r.tasks.length} {r.tasks.length === 1 ? "task" : "tasks"}
                    </Badge>
                  ) : null}
                  {r.overdue ? (
                    <Badge tone="danger">
                      <AlarmClock className="h-3 w-3" strokeWidth={2} /> {r.overdue} overdue
                    </Badge>
                  ) : null}
                </button>

                {expanded ? (
                  <div className="space-y-3 bg-ink-50 px-5 pb-4 pt-1">
                    {r.tasks.length ? (
                      <div>
                        <div className="mb-1 text-[11px] font-semibold uppercase tracking-[0.07em] text-ink-500">
                          Tasks
                        </div>
                        <ul className="space-y-1">
                          {r.tasks.map((t) => (
                            <li key={t.id} className="flex flex-wrap items-center gap-2 text-[12.5px] text-ink-700">
                              <span>{t.title}</span>
                              {t.due_date ? (
                                <Badge tone={t.due_date < today ? "danger" : t.due_date === today ? "warn" : "neutral"}>
                                  {t.due_date < today ? "Overdue · " : ""}{prettyDay(t.due_date)}
                                </Badge>
                              ) : null}
                              {t.priority === "Urgent" ? <Badge tone="danger">Urgent</Badge> : null}
                            </li>
                          ))}
                        </ul>
                      </div>
                    ) : null}

                    {r.tickets.length ? (
                      <div>
                        <div className="mb-1 text-[11px] font-semibold uppercase tracking-[0.07em] text-ink-500">
                          Tickets to raise
                        </div>
                        {/* Grouped the way they are actually raised — one ticket
                            a kind, per seller account — so the list reads as the
                            jobs ahead rather than as a pile of rows. */}
                        <ul className="space-y-1">
                          {[...r.tickets.reduce((m, t) => {
                            const key = `${t.fee} · ${t.account}`;
                            const seen = m.get(key) ?? { n: 0, money: 0 };
                            m.set(key, { n: seen.n + 1, money: seen.money + (t.excess ?? 0) });
                            return m;
                          }, new Map<string, { n: number; money: number }>())].map(([key, v]) => (
                            <li key={key} className="flex flex-wrap items-center gap-2 text-[12.5px] text-ink-700">
                              <span>{key}</span>
                              <Badge tone="neutral">{v.n} {v.n === 1 ? "order" : "orders"}</Badge>
                              {v.money ? <Badge tone="warn">{rupees(v.money)}</Badge> : null}
                            </li>
                          ))}
                        </ul>
                      </div>
                    ) : null}
                  </div>
                ) : null}
              </div>
            );
          })}
        </div>
      </CardBody>
    </Card>
  );
}
