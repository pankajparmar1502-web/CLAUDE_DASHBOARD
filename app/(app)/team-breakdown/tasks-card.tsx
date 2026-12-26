"use client";
import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  AlarmClock, Check, ChevronDown, Copy, ListTodo, MessageSquarePlus,
  Plus, RotateCcw, Send, Trash2, X,
} from "lucide-react";
import { Card, CardBody, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input, Select, Textarea } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { TEAM } from "@/lib/team";
import { istToday, prettyDay } from "@/lib/ist";
import { addTaskUpdate, deleteTask, saveTask, setTaskStatus } from "./actions";
import { useSaveNote } from "@/components/ui/save-note";

export type TaskUpdateRow = { id: string; task_id: string; note: string; created_at: string };

export type TaskRow = {
  id: string; title: string; assigned_to: string; priority: string;
  status: string; due_date: string | null; notes: string;
  created_at: string; completed_at: string | null;
};

export const TASK_PRIORITIES = ["Urgent", "Normal", "Low"] as const;

/* ------------------------------------------------------------------ *
 * Sending a task on WhatsApp, by hand
 *
 * No API yet: the dashboard writes the message, the phone sends it. Where
 * a number is on file the button opens WhatsApp with the text already in
 * the box; otherwise it copies, to be pasted into any chat or group.
 * ------------------------------------------------------------------ */

const label = (member: string) => TEAM.find((m) => m.key === member)?.label ?? member;

/** One task, as it reads in a chat. */
function taskText(t: TaskRow, thread: TaskUpdateRow[]): string {
  const lines = [`*Task — ${label(t.assigned_to)}*`, "", t.title];
  const tags = [
    t.due_date ? `Due: ${prettyDay(t.due_date)}` : null,
    t.priority !== "Normal" ? t.priority : null,
  ].filter(Boolean);
  if (tags.length) lines.push(tags.join(" · "));
  if (t.notes) lines.push("", t.notes);
  if (thread.length) {
    lines.push("", "*Updates*");
    for (const u of thread) lines.push(`• ${prettyDay(u.created_at.slice(0, 10))} — ${u.note}`);
  }
  lines.push("", "Write any update on the dashboard.");
  return lines.join("\n");
}

/** Everything open for one person, numbered. */
function digestText(member: string, list: TaskRow[]): string {
  const lines = [`*${label(member)} — ${list.length} task${list.length === 1 ? "" : "s"}*`, ""];
  list.forEach((t, i) => {
    const tags = [
      t.due_date ? `Due: ${prettyDay(t.due_date)}` : null,
      t.priority !== "Normal" ? t.priority : null,
    ].filter(Boolean);
    lines.push(`${i + 1}. ${t.title}${tags.length ? `\n   ${tags.join(" · ")}` : ""}`);
    if (t.notes) lines.push(`   ${t.notes}`);
  });
  return lines.join("\n");
}

/** Ten digits as stored, dialled as an Indian number. */
const waLink = (phone: string, text: string) =>
  `https://wa.me/${phone.length === 10 ? `91${phone}` : phone.replace(/\D/g, "")}?text=${encodeURIComponent(text)}`;

function SendButtons({ text, phone, size = "sm" }: { text: string; phone?: string; size?: "sm" }) {
  const [done, setDone] = useState(false);
  return (
    <>
      <Button
        size={size}
        variant="ghost"
        title="Copy the message, to paste in any chat or group"
        onClick={async () => {
          try { await navigator.clipboard.writeText(text); setDone(true); setTimeout(() => setDone(false), 1500); }
          catch { window.prompt("Copy the message", text); }
        }}
      >
        {done ? <Check className="h-4 w-4 text-ok" strokeWidth={2} /> : <Copy className="h-4 w-4" strokeWidth={1.75} />}
        {done ? "Copied" : "Copy"}
      </Button>
      {phone ? (
        <a href={waLink(phone, text)} target="_blank" rel="noopener noreferrer">
          <Button size={size} variant="ghost" title="Open WhatsApp with this message ready to send">
            <Send className="h-4 w-4 text-ok" strokeWidth={1.75} /> WhatsApp
          </Button>
        </a>
      ) : null}
    </>
  );
}

type Draft = {
  id?: string; member: string; title: string; detail: string;
  priority: string; due: string;
};

const emptyDraft = (member: string): Draft => ({
  member, title: "", detail: "", priority: "Normal", due: "",
});

/** Red once the due date has passed, amber on the day itself. */
function DueChip({ due, closed }: { due: string | null; closed: boolean }) {
  if (!due) return null;
  const today = istToday();
  const tone = closed || due > today ? "neutral" : due === today ? "warn" : "danger";
  const text = closed || due > today ? prettyDay(due) : due === today ? "Due today" : `Overdue · ${prettyDay(due)}`;
  return (
    <Badge tone={tone}>
      <AlarmClock className="h-3 w-3" strokeWidth={2} /> {text}
    </Badge>
  );
}

export function TasksCard({ tasks, updates, phones }: {
  tasks: TaskRow[]; updates: TaskUpdateRow[]; phones: Record<string, string>;
}) {
  const router = useRouter();
  const [, startTransition] = useTransition();
  const [draft, setDraft] = useState<Draft | null>(null);
  const [openRow, setOpenRow] = useState<string | null>(null);
  const [updateText, setUpdateText] = useState<Record<string, string>>({});
  const [showClosed, setShowClosed] = useState(false);
  const [note, setNote, flash] = useSaveNote();

  // "Done" is what this screen writes; "Completed" is what the old build
  // wrote. Both mean closed.
  const isDone = (t: TaskRow) => t.status === "Done" || t.status === "Completed";

  const threads = useMemo(() => {
    const m = new Map<string, TaskUpdateRow[]>();
    for (const u of updates) m.set(u.task_id, [...(m.get(u.task_id) ?? []), u]);
    return m;
  }, [updates]);

  // Overdue first, then the soonest, then the undated — the order someone
  // would work through them in.
  const open = useMemo(() => tasks
    .filter((t) => !isDone(t))
    .sort((a, b) => (a.due_date ?? "9999").localeCompare(b.due_date ?? "9999")
      || a.created_at.localeCompare(b.created_at)), [tasks]);

  const closed = useMemo(() => tasks
    .filter(isDone)
    .sort((a, b) => (b.completed_at ?? "").localeCompare(a.completed_at ?? "")), [tasks]);

  const today = istToday();
  const overdue = open.filter((t) => t.due_date && t.due_date < today).length;

  const after = (r: { ok: boolean; message: string }) => {
    setNote({ ok: r.ok, text: r.message });
    if (r.ok) { setDraft(null); startTransition(() => router.refresh()); }
  };

  const run = (fn: () => Promise<{ ok: boolean; message: string }>) =>
    startTransition(async () => after(await fn()));

  const submitUpdate = (taskId: string) =>
    startTransition(async () => {
      const r = await addTaskUpdate(taskId, updateText[taskId] ?? "");
      if (r.ok) setUpdateText((s) => ({ ...s, [taskId]: "" }));
      setNote({ ok: r.ok, text: r.message });
      if (r.ok) startTransition(() => router.refresh());
    });

  const row = (t: TaskRow, isClosed: boolean) => {
    const thread = threads.get(t.id) ?? [];
    const expanded = openRow === t.id;
    const who = TEAM.find((m) => m.key === t.assigned_to)?.label ?? t.assigned_to;

    return (
      <div key={t.id} className="border-t border-ink-100 first:border-t-0">
        <button
          type="button"
          onClick={() => setOpenRow(expanded ? null : t.id)}
          className="flex w-full items-start gap-2 px-3 py-2.5 text-left hover:bg-ink-50"
        >
          <ChevronDown
            className={`mt-0.5 h-4 w-4 shrink-0 text-ink-400 transition-transform ${expanded ? "rotate-180" : ""}`}
            strokeWidth={2}
          />
          <span className="min-w-0 flex-1">
            <span className={`block text-[13px] ${isClosed ? "text-ink-500 line-through" : "text-ink-900"}`}>
              {t.title}
            </span>
            <span className="mt-1 flex flex-wrap items-center gap-1.5">
              <Badge tone="brand">{who}</Badge>
              {t.priority === "Urgent" && !isClosed ? <Badge tone="danger">Urgent</Badge> : null}
              {t.priority === "Low" ? <Badge tone="neutral">Low</Badge> : null}
              <DueChip due={t.due_date} closed={isClosed} />
              {thread.length ? (
                <Badge tone="neutral">{thread.length} {thread.length === 1 ? "update" : "updates"}</Badge>
              ) : null}
              {isClosed && t.completed_at ? (
                <Badge tone="ok">
                  <Check className="h-3 w-3" strokeWidth={2} /> Closed {prettyDay(t.completed_at.slice(0, 10))}
                </Badge>
              ) : null}
            </span>
          </span>
        </button>

        {expanded ? (
          <div className="space-y-3 bg-ink-50 px-3 pb-3 pt-1">
            {t.notes ? (
              <p className="whitespace-pre-wrap text-[12.5px] leading-relaxed text-ink-700">{t.notes}</p>
            ) : null}

            {thread.length ? (
              <ol className="space-y-1.5 border-l-2 border-ink-200 pl-3">
                {thread.map((u) => (
                  <li key={u.id} className="text-[12.5px] leading-relaxed text-ink-700">
                    <span className="tabular mr-2 text-[11px] text-ink-500">
                      {prettyDay(u.created_at.slice(0, 10))}
                    </span>
                    <span className="whitespace-pre-wrap">{u.note}</span>
                  </li>
                ))}
              </ol>
            ) : (
              <p className="text-[12px] text-ink-500">No updates written yet.</p>
            )}

            {!isClosed ? (
              <div className="flex items-start gap-2">
                <Textarea
                  rows={2}
                  value={updateText[t.id] ?? ""}
                  onChange={(e) => setUpdateText((s) => ({ ...s, [t.id]: e.target.value }))}
                  placeholder="What happened on this task?"
                  className="flex-1"
                />
                <Button size="sm" variant="ghost" onClick={() => submitUpdate(t.id)}>
                  <MessageSquarePlus className="h-4 w-4" strokeWidth={2} /> Add
                </Button>
              </div>
            ) : null}

            <div className="flex flex-wrap gap-2">
              {isClosed ? (
                <Button size="sm" variant="ghost" onClick={() => run(() => setTaskStatus(t.id, true))}>
                  <RotateCcw className="h-4 w-4" strokeWidth={2} /> Reopen
                </Button>
              ) : (
                <>
                  <Button size="sm" onClick={() => run(() => setTaskStatus(t.id, false))}>
                    <Check className="h-4 w-4" strokeWidth={2} /> Close task
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => setDraft({
                      id: t.id, member: t.assigned_to, title: t.title,
                      detail: t.notes, priority: t.priority, due: t.due_date ?? "",
                    })}
                  >
                    Edit
                  </Button>
                </>
              )}
              <SendButtons text={taskText(t, thread)} phone={phones[t.assigned_to] || undefined} />
              <Button size="sm" variant="ghost" onClick={() => run(() => deleteTask(t.id))}>
                <Trash2 className="h-4 w-4 text-danger" strokeWidth={2} /> Delete
              </Button>
            </div>
          </div>
        ) : null}
      </div>
    );
  };

  return (
    <Card className="mb-4">
      {flash}
      <CardHeader>
        <div className="min-w-0">
          <CardTitle>
            <ListTodo className="mr-1.5 inline h-4 w-4 text-brand-700" strokeWidth={1.75} /> Special tasks
          </CardTitle>
          <p className="mt-1 text-[12px] text-ink-500">
            {open.length
              ? <>{open.length} open{overdue ? <> · <span className="text-danger">{overdue} overdue</span></> : null}</>
              : "Nothing open"}
            {closed.length ? ` · ${closed.length} closed` : ""}
          </p>
        </div>
        <Button size="sm" onClick={() => setDraft(emptyDraft(TEAM[0].key))}>
          <Plus className="h-4 w-4" strokeWidth={2} /> Assign task
        </Button>
      </CardHeader>

      <CardBody className="pt-0">
        {note ? (
          <div className={note.ok
            ? "mb-3 rounded-card bg-ok-bg px-3 py-2 text-[13px] text-ok"
            : "mb-3 rounded-card bg-danger-bg px-3 py-2 text-[13px] text-danger"}>
            {note.text}
          </div>
        ) : null}

        {draft ? (
          <div className="mb-3 space-y-2 rounded-card border border-ink-200 bg-ink-50 p-3">
            <div className="grid gap-2 sm:grid-cols-3">
              <Select
                value={draft.member}
                onChange={(e) => setDraft({ ...draft, member: e.target.value })}
              >
                {TEAM.map((m) => <option key={m.key} value={m.key}>{m.label}</option>)}
              </Select>
              <Select
                value={draft.priority}
                onChange={(e) => setDraft({ ...draft, priority: e.target.value })}
              >
                {TASK_PRIORITIES.map((p) => <option key={p} value={p}>{p}</option>)}
              </Select>
              <Input
                type="date"
                value={draft.due}
                onChange={(e) => setDraft({ ...draft, due: e.target.value })}
              />
            </div>
            <Input
              value={draft.title}
              onChange={(e) => setDraft({ ...draft, title: e.target.value })}
              placeholder="What needs doing"
            />
            <Textarea
              rows={2}
              value={draft.detail}
              onChange={(e) => setDraft({ ...draft, detail: e.target.value })}
              placeholder="Any detail — which account, which order, where to look"
            />
            <div className="flex gap-2">
              <Button size="sm" onClick={() => run(() => saveTask(draft))}>
                {draft.id ? "Save" : "Assign"}
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setDraft(null)}>
                <X className="h-4 w-4" strokeWidth={2} /> Cancel
              </Button>
            </div>
          </div>
        ) : null}

        {open.length ? (
          <>
            {/* Send someone their whole open list in one message, rather than
                one chat per task. */}
            <div className="mb-3 space-y-1.5 rounded-card border border-ink-200 bg-ink-50 p-2.5">
              <div className="text-[11px] font-semibold uppercase tracking-[0.07em] text-ink-500">
                Send the open list
              </div>
              {TEAM.filter((m) => open.some((t) => t.assigned_to === m.key)).map((m) => {
                const list = open.filter((t) => t.assigned_to === m.key);
                return (
                  <div key={m.key} className="flex flex-wrap items-center gap-2">
                    <span className="w-24 shrink-0 truncate text-[12px] text-ink-700">{m.label}</span>
                    <span className="tabular w-14 shrink-0 text-[12px] text-ink-500">{list.length} open</span>
                    <SendButtons text={digestText(m.key, list)} phone={phones[m.key] || undefined} />
                  </div>
                );
              })}
            </div>
            <div className="overflow-hidden rounded-card border border-ink-200">
              {open.map((t) => row(t, false))}
            </div>
          </>
        ) : (
          <p className="text-[12.5px] text-ink-500">
            No open tasks. Use <strong>Assign task</strong> for anything outside someone&rsquo;s usual work.
          </p>
        )}

        {closed.length ? (
          <div className="mt-3">
            <button
              type="button"
              onClick={() => setShowClosed((s) => !s)}
              className="flex items-center gap-1.5 text-[12px] text-ink-600 hover:text-ink-900"
            >
              <ChevronDown className={`h-4 w-4 transition-transform ${showClosed ? "rotate-180" : ""}`} strokeWidth={2} />
              {closed.length} closed
            </button>
            {showClosed ? (
              <div className="mt-2 overflow-hidden rounded-card border border-ink-200">
                {closed.map((t) => row(t, true))}
              </div>
            ) : null}
          </div>
        ) : null}
      </CardBody>
    </Card>
  );
}
