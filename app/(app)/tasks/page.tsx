import { requireStaff } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { readAll } from "@/lib/orders";
import { TasksView, type TaskRow } from "./tasks-view";

export const dynamic = "force-dynamic";

export default async function TasksPage() {
  await requireStaff();
  const supabase = await createClient();
  const [tasks, team] = await Promise.all([
    readAll<TaskRow>((a, b) =>
      supabase.from("tasks").select("id,title,assigned_to,priority,status,due_date,notes,created_at,completed_at")
        .order("created_at", { ascending: false }).range(a, b)),
    readAll<{ name: string }>((a, b) => supabase.from("team_members").select("name").order("name").range(a, b)),
  ]);
  return <TasksView tasks={tasks} team={team.map((t) => t.name)} />;
}
