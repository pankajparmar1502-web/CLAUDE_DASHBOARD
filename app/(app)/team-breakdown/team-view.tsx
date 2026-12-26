"use client";
import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  Boxes, ChevronDown, ClipboardList, Clock, Image as ImageIcon, IndianRupee,
  MessageSquare, Pencil, Plus, Printer, Ticket, Trash2, Truck, Users, X,
} from "lucide-react";
import { Card, CardBody, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input, Select, Textarea } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { FREQUENCIES, SHARED, SHARED_LABEL, TEAM, readMinutes, weeklyMinutes } from "@/lib/team";
import { deleteResponsibility, saveResponsibility } from "./actions";
import { useSaveNote } from "@/components/ui/save-note";

export type ResponsibilityRow = {
  id: string; member: string; title: string;
  description: string | null; minutes: number | null; frequency: string;
};

type Draft = { id?: string; member: string; title: string; description: string; minutes: string; frequency: string };

/**
 * A picture for the kind of job, read off its title.
 *
 * Every responsibility looked the same in a list, so the eye had to read each
 * one to find the printing jobs or the ticket ones. The words the team already
 * uses are enough to tell them apart.
 */
const JOB_ICONS: { test: RegExp; Icon: typeof Printer; tint: string }[] = [
  { test: /label|print/i, Icon: Printer, tint: "text-brand-700" },
  { test: /ticket|complaint|claim/i, Icon: Ticket, tint: "text-danger" },
  { test: /dispatch|courier|pickup|ship|parcel/i, Icon: Truck, tint: "text-ok" },
  { test: /stock|inventor|pack/i, Icon: Boxes, tint: "text-ink-700" },
  { test: /photo|image|catalog|listing/i, Icon: ImageIcon, tint: "text-brand-700" },
  { test: /payment|settle|price|account|finance/i, Icon: IndianRupee, tint: "text-ok" },
  { test: /reply|message|chat|call|customer/i, Icon: MessageSquare, tint: "text-ink-700" },
];

function JobIcon({ title }: { title: string }) {
  const found = JOB_ICONS.find((j) => j.test.test(title));
  const Icon = found?.Icon ?? ClipboardList;
  return (
    <span className="flex h-5 w-5 shrink-0 items-center justify-center">
      <Icon className={`h-4 w-4 ${found?.tint ?? "text-ink-400"}`} strokeWidth={1.75} />
    </span>
  );
}

export function TeamBreakdownView({ rows }: { rows: ResponsibilityRow[] }) {
  const router = useRouter();
  const [, startTransition] = useTransition();
  const [draft, setDraft] = useState<Draft | null>(null);
  const [openRow, setOpenRow] = useState<string | null>(null);
  const [note, setNote, flash] = useSaveNote();

  const shared = useMemo(() => rows.filter((r) => r.member === SHARED), [rows]);

  const byMember = useMemo(() => {
    const m = new Map<string, ResponsibilityRow[]>();
    for (const r of rows) m.set(r.member, [...(m.get(r.member) ?? []), r]);
    return m;
  }, [rows]);

  const after = (r: { ok: boolean; message: string }) => {
    setNote({ ok: r.ok, text: r.message });
    if (r.ok) { setDraft(null); startTransition(() => router.refresh()); }
  };

  return (
    <>
      {flash}
      {note ? (
        <div className={note.ok ? "mb-4 rounded-card bg-ok-bg px-3 py-2 text-[13px] text-ok" : "mb-4 rounded-card bg-danger-bg px-3 py-2 text-[13px] text-danger"}>{note.text}</div>
      ) : null}

      {/* Who carries how much, in one glance. The cards below say it in
          numbers, but a reader had to add them up across the screen. */}
      <Card className="mb-4">
        <CardBody>
          <div className="mb-2 text-[11px] font-semibold uppercase tracking-[0.07em] text-ink-500">
            Share of the written-down work
          </div>
          <div className="space-y-1.5">
            {TEAM.map((t) => {
              const n = (byMember.get(t.key) ?? []).length;
              const most = Math.max(1, ...TEAM.map((x) => (byMember.get(x.key) ?? []).length));
              return (
                <div key={t.key} className="flex items-center gap-3">
                  <span className="w-24 shrink-0 truncate text-[12px] text-ink-700">{t.label}</span>
                  <span className="h-2.5 flex-1 overflow-hidden rounded-full bg-ink-100">
                    <span className="block h-full rounded-full bg-brand-700 transition-[width]"
                      style={{ width: `${(n / most) * 100}%` }} />
                  </span>
                  <span className="tabular w-16 shrink-0 text-right text-[12px] text-ink-600">
                    {n} {n === 1 ? "job" : "jobs"}
                  </span>
                </div>
              );
            })}
          </div>
        </CardBody>
      </Card>

      {/* Work that belongs to the whole shop. It sits above the people so it
          is read first: it is what everyone is meant to be doing before
          anyone's own list starts. */}
      <Card className="mb-4 border-brand-200">
        <CardHeader>
          <div className="min-w-0">
            <CardTitle>
              <Users className="mr-1.5 inline h-4 w-4 text-brand-700" strokeWidth={1.75} /> {SHARED_LABEL}
            </CardTitle>
            <p className="mt-1 text-[12px] text-ink-500">
              {shared.length
                ? <>{shared.length} {shared.length === 1 ? "job" : "jobs"} the whole team carries together</>
                : "Work that is nobody's alone — packing days, stock counts, the shop floor"}
            </p>
          </div>
          <Button size="sm" onClick={() => setDraft({
            member: SHARED, title: "", description: "", minutes: "", frequency: "Daily",
          })}>
            <Plus className="h-4 w-4" strokeWidth={2} /> Add
          </Button>
        </CardHeader>
        <CardBody className="p-0">
          {shared.length ? (
            <ul className="divide-y divide-ink-100">
              {shared.map((r) => (
                <li key={r.id} className="group px-5 py-2.5">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <button type="button"
                        onClick={() => setOpenRow(openRow === r.id ? null : r.id)}
                        className="flex w-full items-center gap-2 text-left">
                        <JobIcon title={r.title} />
                        <span className="min-w-0 flex-1 truncate text-[13px] font-medium text-ink-900">
                          {r.title}
                        </span>
                        {r.description ? (
                          <ChevronDown
                            className={`h-3.5 w-3.5 shrink-0 text-ink-400 transition-transform ${openRow === r.id ? "rotate-180" : ""}`}
                            strokeWidth={2} />
                        ) : null}
                      </button>
                      {r.description && openRow === r.id ? (
                        <p className="mt-1.5 whitespace-pre-wrap pl-7 text-[12px] leading-relaxed text-ink-600">
                          {r.description}
                        </p>
                      ) : null}
                      <div className="mt-1.5 flex flex-wrap items-center gap-1.5 pl-7">
                        <Badge tone="neutral">{r.frequency}</Badge>
                        {r.minutes != null ? <Badge tone="brand">{readMinutes(r.minutes)} a round</Badge> : null}
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-1 opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100">
                      <Button size="icon" title="Edit" onClick={() => setDraft({
                        id: r.id, member: r.member, title: r.title,
                        description: r.description ?? "", minutes: r.minutes == null ? "" : String(r.minutes),
                        frequency: r.frequency,
                      })}><Pencil className="h-4 w-4" strokeWidth={1.75} /></Button>
                      <Button size="icon" title="Remove" onClick={async () => {
                        if (!window.confirm(`Remove "${r.title}" from everyone?`)) return;
                        after(await deleteResponsibility(r.id));
                      }}><Trash2 className="h-4 w-4" strokeWidth={1.75} /></Button>
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <p className="px-5 py-8 text-center text-[13px] text-ink-500">
              Nothing shared yet. Use <strong>Add</strong> for the work everyone pitches into.
            </p>
          )}
        </CardBody>
      </Card>

      <div className="grid gap-4 lg:grid-cols-2 2xl:grid-cols-3">
        {TEAM.map(({ key, label }) => {
          const list = byMember.get(key) ?? [];

          // Only work that comes round on a fixed rhythm can add up to a week.
          const weekly = list.reduce<number | null>((sum, r) => {
            const w = weeklyMinutes(r.minutes, r.frequency);
            return w == null ? sum : (sum ?? 0) + w;
          }, null);
          const unscheduled = list.filter((r) => weeklyMinutes(r.minutes, r.frequency) == null).length;

          return (
            <Card key={key} className="flex flex-col">
              <CardHeader>
                <div className="min-w-0">
                  <CardTitle>{label}</CardTitle>
                  <p className="mt-1 flex items-center gap-1.5 text-[12px] text-ink-500">
                    <Clock className="h-3.5 w-3.5" strokeWidth={1.75} />
                    {/* The weekly total only means something once the minutes
                        are filled in, and they are filled in for almost none
                        of these. An empty "a week" said nothing. */}
                    {list.length
                      ? <>
                          {weekly != null ? <>{readMinutes(weekly)} a week &middot; </> : null}
                          {list.length} {list.length === 1 ? "responsibility" : "responsibilities"}
                          {weekly != null && unscheduled ? <> &middot; {unscheduled} untimed</> : null}
                        </>
                      : "Nothing assigned yet"}
                  </p>
                </div>
                <Button
                  size="sm"
                  onClick={() => setDraft({ member: key, title: "", description: "", minutes: "", frequency: "Daily" })}
                >
                  <Plus className="h-4 w-4" strokeWidth={2} /> Add
                </Button>
              </CardHeader>

              <CardBody className="flex-1 p-0">
                {list.length ? (
                  <ul className="divide-y divide-ink-100">
                    {list.map((r) => (
                      <li key={r.id} className="group px-5 py-2.5">
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0 flex-1">
                            {/* The title and the icon for what kind of job it
                                is. Descriptions are long and every card held
                                several, so the list read as a wall of text:
                                the description opens on a click instead. */}
                            <button type="button"
                              onClick={() => setOpenRow(openRow === r.id ? null : r.id)}
                              className="flex w-full items-center gap-2 text-left">
                              <JobIcon title={r.title} />
                              <span className="min-w-0 flex-1 truncate text-[13px] font-medium text-ink-900">
                                {r.title}
                              </span>
                              {r.description ? (
                                <ChevronDown
                                  className={`h-3.5 w-3.5 shrink-0 text-ink-400 transition-transform ${openRow === r.id ? "rotate-180" : ""}`}
                                  strokeWidth={2} />
                              ) : null}
                            </button>

                            {r.description && openRow === r.id ? (
                              <p className="mt-1.5 whitespace-pre-wrap pl-7 text-[12px] leading-relaxed text-ink-600">
                                {r.description}
                              </p>
                            ) : null}

                            <div className="mt-1.5 flex flex-wrap items-center gap-1.5 pl-7">
                              <Badge tone="neutral">{r.frequency}</Badge>
                              {r.minutes != null ? <Badge tone="brand">{readMinutes(r.minutes)} a round</Badge> : null}
                              {weeklyMinutes(r.minutes, r.frequency) != null ? (
                                <span className="text-[11px] text-ink-500">
                                  {readMinutes(weeklyMinutes(r.minutes, r.frequency))} a week
                                </span>
                              ) : null}
                            </div>
                          </div>

                          <div className="flex shrink-0 items-center gap-1 opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100">
                            <Button size="icon" title="Edit" onClick={() => setDraft({
                              id: r.id, member: r.member, title: r.title,
                              description: r.description ?? "", minutes: r.minutes == null ? "" : String(r.minutes),
                              frequency: r.frequency,
                            })}><Pencil className="h-4 w-4" strokeWidth={1.75} /></Button>
                            <Button size="icon" title="Remove" onClick={async () => {
                              if (!window.confirm(`Remove "${r.title}" from ${label}?`)) return;
                              after(await deleteResponsibility(r.id));
                            }}><Trash2 className="h-4 w-4" strokeWidth={1.75} /></Button>
                          </div>
                        </div>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="px-5 py-10 text-center text-[13px] text-ink-500">
                    No responsibilities written down for {label} yet.
                  </p>
                )}
              </CardBody>

              {unscheduled ? (
                <div className="border-t border-ink-100 px-5 py-2.5 text-[11px] text-ink-500">
                  {unscheduled} {unscheduled === 1 ? "is" : "are"} per order or as needed, so {unscheduled === 1 ? "it is" : "they are"} not in the weekly total.
                </div>
              ) : null}
            </Card>
          );
        })}
      </div>

      <p className="mt-4 text-xs leading-relaxed text-ink-500">
        Time is for <strong className="text-ink-700">one round</strong> of the job, not for the week. The weekly
        figure is worked out from that and how often it comes round — daily counts seven times, monthly about
        once a quarter of a month. Per-order and as-needed work has no fixed count, so it is left out of the
        weekly total rather than guessed at; a made-up number there would quietly make someone look busier
        than they are.
      </p>

      {draft ? (
        <DraftDialog
          draft={draft}
          label={draft.member === SHARED ? SHARED_LABEL : (TEAM.find((t) => t.key === draft.member)?.label ?? draft.member)}
          onChange={setDraft}
          onClose={() => setDraft(null)}
          onDone={after}
        />
      ) : null}
    </>
  );
}

function DraftDialog({ draft, label, onChange, onClose, onDone }: {
  draft: Draft; label: string;
  onChange: (d: Draft) => void;
  onClose: () => void;
  onDone: (r: { ok: boolean; message: string }) => void;
}) {
  const [busy, setBusy] = useState(false);
  const weekly = weeklyMinutes(draft.minutes === "" ? null : Number(draft.minutes), draft.frequency);

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-brand-950/50 p-4 backdrop-blur-sm sm:p-8" onClick={onClose}>
      <div className="w-full max-w-lg rounded-card border border-ink-200 bg-white shadow-pop" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between gap-3 border-b border-ink-200 px-5 py-3.5">
          <h3 className="text-[15px] font-semibold text-ink-900">
            {draft.id ? "Edit responsibility" : "New responsibility"} &middot;{" "}
            <span className="font-normal text-ink-600">{label}</span>
          </h3>
          <button onClick={onClose} className="text-ink-400 transition-colors hover:text-ink-900" aria-label="Close">
            <X className="h-4 w-4" strokeWidth={2} />
          </button>
        </div>

        <div className="space-y-3 p-5">
          <label className="block">
            <span className="mb-1.5 block text-xs font-medium text-ink-600">Responsibility</span>
            <Input value={draft.title} onChange={(e) => onChange({ ...draft, title: e.target.value })}
              placeholder="e.g. Pack and hand over Meesho parcels" autoFocus />
          </label>

          <label className="block">
            <span className="mb-1.5 block text-xs font-medium text-ink-600">Description</span>
            <Textarea rows={4} value={draft.description}
              onChange={(e) => onChange({ ...draft, description: e.target.value })}
              placeholder="What it involves, start to finish, so someone else could pick it up." />
          </label>

          <div className="grid grid-cols-2 gap-3">
            <label className="block">
              <span className="mb-1.5 block text-xs font-medium text-ink-600">Time for one round</span>
              <Input type="number" min="0" step="5" value={draft.minutes}
                onChange={(e) => onChange({ ...draft, minutes: e.target.value })} placeholder="minutes" />
            </label>
            <label className="block">
              <span className="mb-1.5 block text-xs font-medium text-ink-600">How often</span>
              <Select value={draft.frequency} onChange={(e) => onChange({ ...draft, frequency: e.target.value })}>
                {FREQUENCIES.map((f) => <option key={f} value={f}>{f}</option>)}
              </Select>
            </label>
          </div>

          <p className="text-xs text-ink-500">
            {weekly != null
              ? <>That works out to about <strong className="text-ink-800">{readMinutes(weekly)} a week</strong>.</>
              : "Per-order and as-needed work stays out of the weekly total, since there is no fixed number of rounds."}
          </p>

          <div className="flex justify-end gap-2 pt-1">
            <Button onClick={onClose}>Cancel</Button>
            <Button variant="primary" disabled={busy || !draft.title.trim()} onClick={async () => {
              setBusy(true);
              onDone(await saveResponsibility(draft));
              setBusy(false);
            }}>{busy ? "Saving…" : draft.id ? "Save" : "Add"}</Button>
          </div>
        </div>
      </div>
    </div>
  );
}
