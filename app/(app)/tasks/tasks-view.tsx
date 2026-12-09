"use client";
import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Plus, Trash2 } from "lucide-react";
import { PageHeader } from "@/components/page-header";
import { ExportButtons } from "@/components/export-buttons";
import { Card, CardBody, CardHeader, CardTitle } from "@/components/ui/card";
import { TabStrip } from "@/components/ui/tabs";
import { Button } from "@/components/ui/button";
import { Input, Select, Label, Textarea } from "@/components/ui/input";
import { TableWrap, Table, Th, Td, Tr, Empty } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { prettyDay } from "@/lib/ist";
import { addTask, deleteTask, setTaskStatus } from "./actions";

export type TaskRow = {
  id: string; title: string; assigned_to: string; priority: string; status: string;
  due_date: string | null; notes: string; created_at: string; completed_at: string | null;
};

export function TasksView({ tasks, team }: { tasks: TaskRow[]; team: string[] }) {
  const router = useRouter();
  const [, startTransition] = useTransition();
  const [status, setStatus] = useState<"open" | "all" | "Completed">("open");
  const [adding, setAdding] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);

  const after = (r: { ok: boolean; message: string }) => {
    setNote({ ok: r.ok, text: r.message });
    if (r.ok) { startTransition(() => router.refresh()); setAdding(false); }
  };

  const rows = useMemo(() => {
    if (status === "all") return tasks;
    if (status === "Completed") return tasks.filter((t) => t.status === "Completed");
    return tasks.filter((t) => t.status !== "Completed");
  }, [tasks, status]);

  const exportTable = () => ({
    title: "Tasks", name: "tasks",
    columns: ["Title", "Assigned to", "Priority", "Status", "Due", "Notes"],
    rows: rows.map((t) => [t.title, t.assigned_to, t.priority, t.status, t.due_date ?? "", t.notes]),
  });

  return (
    <>
      <PageHeader title="Tasks" subtitle="What the team is working on" actions={<ExportButtons build={exportTable} />} />

      {note ? <div className={note.ok ? "mb-3 rounded-card bg-ok-bg px-3 py-2 text-[13px] text-ok" : "mb-3 rounded-card bg-danger-bg px-3 py-2 text-[13px] text-danger"}>{note.text}</div> : null}

      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <TabStrip value={status} onChange={setStatus} tabs={[
          { value: "open", label: "Open", count: tasks.filter((t) => t.status !== "Completed").length },
          { value: "Completed", label: "Completed", count: tasks.filter((t) => t.status === "Completed").length },
          { value: "all", label: "All", count: tasks.length },
        ]} />
        <Button variant="primary" size="sm" onClick={() => setAdding(!adding)}><Plus className="h-4 w-4" strokeWidth={2} /> New task</Button>
      </div>

      {adding && (
        <Card className="mb-3">
          <CardHeader><CardTitle>New task</CardTitle></CardHeader>
          <CardBody>
            <form action={async (fd) => after(await addTask(fd))} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div className="lg:col-span-2"><Label>Title</Label><Input name="title" required /></div>
              <div><Label>Assign to</Label><Select name="assigned_to" required>{team.map((t) => <option key={t} value={t}>{t}</option>)}</Select></div>
              <div><Label>Priority</Label><Select name="priority" defaultValue="Normal"><option>Urgent</option><option>Normal</option><option>Low</option></Select></div>
              <div><Label>Due date</Label><Input type="date" name="due_date" /></div>
              <div className="lg:col-span-3"><Label>Notes</Label><Textarea name="notes" rows={2} /></div>
              <div className="flex items-end gap-2 lg:col-span-4">
                <Button type="submit" variant="primary">Save task</Button>
                <Button type="button" onClick={() => setAdding(false)}>Cancel</Button>
              </div>
            </form>
          </CardBody>
        </Card>
      )}

      <TableWrap>
        <Table>
          <thead><tr><Th>Task</Th><Th>Assigned to</Th><Th>Priority</Th><Th>Due</Th><Th>Status</Th><Th /></tr></thead>
          <tbody>
            {rows.map((t) => (
              <Tr key={t.id}>
                <Td>
                  <div className="font-medium text-ink-900">{t.title}</div>
                  {t.notes ? <div className="mt-1 max-w-xl whitespace-pre-wrap text-[12px] leading-snug text-ink-500">{t.notes.slice(0, 300)}</div> : null}
                </Td>
                <Td>{t.assigned_to}</Td>
                <Td>{t.priority === "Urgent" ? <Badge tone="danger">Urgent</Badge> : t.priority === "Low" ? <Badge>Low</Badge> : <Badge tone="neutral">Normal</Badge>}</Td>
                <Td className="whitespace-nowrap text-ink-600">{t.due_date ? prettyDay(t.due_date) : "—"}</Td>
                <Td>
                  <Select value={t.status} className="h-8 w-36 text-[13px]"
                    onChange={async (e) => after(await setTaskStatus(t.id, e.target.value as "Pending" | "In Progress" | "Completed"))}>
                    <option>Pending</option><option>In Progress</option><option>Completed</option>
                  </Select>
                </Td>
                <Td className="text-right">
                  <button className="text-ink-400 transition-colors hover:text-danger" title="Delete"
                    onClick={async () => { if (window.confirm("Delete this task?")) after(await deleteTask(t.id)); }}>
                    <Trash2 className="h-4 w-4" strokeWidth={1.75} />
                  </button>
                </Td>
              </Tr>
            ))}
            {!rows.length ? <Empty colSpan={6}>No tasks here.</Empty> : null}
          </tbody>
        </Table>
      </TableWrap>
    </>
  );
}
