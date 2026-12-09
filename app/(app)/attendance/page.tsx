import { requireStaff } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { readAll } from "@/lib/orders";
import { resolveRange, type RangeKey } from "@/lib/ist";
import { AttendanceView, type AttendanceRow, type MemberRow } from "./attendance-view";

export const dynamic = "force-dynamic";

type Search = { range?: string; from?: string; to?: string };

export default async function AttendancePage({ searchParams }: { searchParams: Promise<Search> }) {
  await requireStaff();
  const sp = await searchParams;
  const rangeKey = (sp.range as RangeKey) || "month";
  const { from, to } = resolveRange(rangeKey, sp.from, sp.to);

  const supabase = await createClient();
  const [records, team] = await Promise.all([
    readAll<AttendanceRow>((a, b) =>
      supabase.from("staff_attendance").select("id,staff_name,work_date,status,in_at,out_at,note,manual")
        .gte("work_date", from).lte("work_date", to).order("work_date", { ascending: false }).range(a, b)),
    readAll<MemberRow>((a, b) =>
      supabase.from("team_members").select("name,phone,salary_type,salary_rate").order("name").range(a, b)),
  ]);

  return <AttendanceView rangeKey={rangeKey} from={from} to={to} records={records} team={team} />;
}
