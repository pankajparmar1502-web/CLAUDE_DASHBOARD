"use client";
import { useMemo, useState } from "react";
import { PageHeader } from "@/components/page-header";
import { DateRangePicker } from "@/components/date-range";
import { ExportButtons } from "@/components/export-buttons";
import { StatCard } from "@/components/ui/card";
import { TabStrip } from "@/components/ui/tabs";
import { TableWrap, Table, Th, Td, Tr, Empty } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { count, inr, rupees } from "@/lib/utils";
import { prettyDay, type RangeKey } from "@/lib/ist";

export type AttendanceRow = {
  id: string; staff_name: string; work_date: string; status: string;
  in_at: string | null; out_at: string | null; note: string | null; manual: boolean;
};
export type MemberRow = { name: string; phone: string; salary_type: string; salary_rate: number };

const WEIGHT: Record<string, number> = { Present: 1, "Half Day": 0.5, Absent: 0, Leave: 0 };
const clock = (ts: string | null) =>
  ts ? new Date(ts).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", hour12: true, timeZone: "Asia/Kolkata" }) : "—";

export function AttendanceView(props: {
  rangeKey: RangeKey; from: string; to: string; records: AttendanceRow[]; team: MemberRow[];
}) {
  const [tab, setTab] = useState<"days" | "salary">("days");

  const summary = useMemo(() => {
    const m = new Map<string, { present: number; half: number; absent: number; leave: number; worked: number }>();
    for (const t of props.team) m.set(t.name, { present: 0, half: 0, absent: 0, leave: 0, worked: 0 });
    for (const r of props.records) {
      const e = m.get(r.staff_name) ?? { present: 0, half: 0, absent: 0, leave: 0, worked: 0 };
      if (r.status === "Present") e.present++;
      else if (r.status === "Half Day") e.half++;
      else if (r.status === "Absent") e.absent++;
      else e.leave++;
      e.worked += WEIGHT[r.status] ?? 0;
      m.set(r.staff_name, e);
    }
    const days = new Set(props.records.map((r) => r.work_date)).size || 1;
    return props.team.map((t) => {
      const e = m.get(t.name)!;
      const rate = Number(t.salary_rate ?? 0);
      const pay = t.salary_type === "daily" ? e.worked * rate : (rate / 30) * e.worked;
      return { ...t, ...e, days, pay: Math.round(pay * 100) / 100 };
    });
  }, [props.records, props.team]);

  const exportTable = () =>
    tab === "salary"
      ? { title: "Attendance and salary", name: "attendance-salary",
          columns: ["Staff", "Phone", "Present", "Half days", "Absent", "Leave", "Days worked", "Salary type", "Rate", "Pay for range"],
          rows: summary.map((s) => [s.name, s.phone, s.present, s.half, s.absent, s.leave, s.worked, s.salary_type, Number(s.salary_rate), s.pay]) }
      : { title: "Attendance", name: "attendance",
          columns: ["Date", "Staff", "Status", "In", "Out", "Entered", "Note"],
          rows: props.records.map((r) => [r.work_date, r.staff_name, r.status, clock(r.in_at), clock(r.out_at), r.manual ? "Manual" : "Punch", r.note ?? ""]) };

  const present = props.records.filter((r) => r.status === "Present").length;

  return (
    <>
      <PageHeader
        title="Attendance & Salary"
        subtitle={<DateRangePicker range={props.rangeKey} from={props.from} to={props.to} />}
        actions={<ExportButtons build={exportTable} />}
      />

      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Team members" value={count(props.team.length)} />
        <StatCard label="Records in range" value={count(props.records.length)} />
        <StatCard label="Present marks" value={count(present)} tone="ok" />
        <StatCard label="Pay for range" value={rupees(summary.reduce((a, s) => a + s.pay, 0), 0)} />
      </div>

      <TabStrip className="mb-3" value={tab} onChange={setTab} tabs={[
        { value: "days", label: "Day by day", count: props.records.length },
        { value: "salary", label: "Salary summary", count: props.team.length },
      ]} />

      {tab === "days" ? (
        <TableWrap>
          <Table>
            <thead><tr><Th>Date</Th><Th>Staff</Th><Th>Status</Th><Th>In</Th><Th>Out</Th><Th>Entered</Th><Th>Note</Th></tr></thead>
            <tbody>
              {props.records.map((r) => (
                <Tr key={r.id}>
                  <Td className="whitespace-nowrap">{prettyDay(r.work_date)}</Td>
                  <Td className="font-medium">{r.staff_name}</Td>
                  <Td>
                    {r.status === "Present" ? <Badge tone="ok">Present</Badge>
                      : r.status === "Half Day" ? <Badge tone="warn">Half day</Badge>
                      : r.status === "Leave" ? <Badge>Leave</Badge>
                      : <Badge tone="danger">Absent</Badge>}
                  </Td>
                  <Td className="tabular text-ink-600">{clock(r.in_at)}</Td>
                  <Td className="tabular text-ink-600">{clock(r.out_at)}</Td>
                  <Td className="text-ink-600">{r.manual ? "Manual" : "Punch"}</Td>
                  <Td className="text-ink-600">{r.note || "—"}</Td>
                </Tr>
              ))}
              {!props.records.length ? <Empty colSpan={7}>No attendance recorded in this range.</Empty> : null}
            </tbody>
          </Table>
        </TableWrap>
      ) : (
        <TableWrap>
          <Table>
            <thead><tr><Th>Staff</Th><Th>Phone</Th><Th className="text-right">Present</Th><Th className="text-right">Half days</Th><Th className="text-right">Absent</Th><Th className="text-right">Leave</Th><Th className="text-right">Days worked</Th><Th>Salary</Th><Th className="text-right">Pay for range</Th></tr></thead>
            <tbody>
              {summary.map((s) => (
                <Tr key={s.name}>
                  <Td className="font-medium">{s.name}</Td>
                  <Td className="tabular text-ink-600">{s.phone || "—"}</Td>
                  <Td className="tabular text-right">{s.present}</Td>
                  <Td className="tabular text-right">{s.half}</Td>
                  <Td className="tabular text-right">{s.absent}</Td>
                  <Td className="tabular text-right">{s.leave}</Td>
                  <Td className="tabular text-right font-medium">{inr(s.worked, 1)}</Td>
                  <Td className="text-ink-600">{Number(s.salary_rate) > 0 ? `${rupees(Number(s.salary_rate), 0)} ${s.salary_type}` : "Not set"}</Td>
                  <Td className="tabular text-right font-semibold">{Number(s.salary_rate) > 0 ? rupees(s.pay) : "—"}</Td>
                </Tr>
              ))}
              {!summary.length ? <Empty colSpan={9} /> : null}
            </tbody>
          </Table>
        </TableWrap>
      )}
    </>
  );
}
