"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { KeyRound } from "lucide-react";
import { PageHeader } from "@/components/page-header";
import { Card, CardBody } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/input";
import { TableWrap, Table, Th, Td, Tr, Empty } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { prettyDateTime } from "@/lib/ist";
import { setUserPassword, setUserRole } from "./actions";
import { useSaveNote } from "@/components/ui/save-note";

export type UserRow = {
  id: string; email: string; role: "admin" | "reviewer" | null;
  hasPassword: boolean; lastSignIn: string | null; createdAt: string;
};

export function UsersView({ users, meId }: { users: UserRow[]; meId: string }) {
  const router = useRouter();
  const [, startTransition] = useTransition();
  const [note, setNote, flash] = useSaveNote();
  const [resetting, setResetting] = useState<string | null>(null);
  const [password, setPassword] = useState("");

  const after = (r: { ok: boolean; message: string }) => {
    setNote({ ok: r.ok, text: r.message });
    if (r.ok) startTransition(() => router.refresh());
  };

  return (
    <>
      <PageHeader
        title="Users"
        subtitle="Who can open the dashboard, and what they can do. A person with no role sees only the waiting-for-access screen."
      />

      {flash}
      {note ? (
        <div className={note.ok ? "mb-3 rounded-card bg-ok-bg px-3 py-2 text-[13px] text-ok" : "mb-3 rounded-card bg-danger-bg px-3 py-2 text-[13px] text-danger"}>{note.text}</div>
      ) : null}

      <Card className="mb-4">
        <CardBody className="text-[13px] leading-relaxed text-ink-600">
          <strong className="text-ink-900">Admin</strong> can change settings, connect Google Drive, import data and manage users.{" "}
          <strong className="text-ink-900">Reviewer</strong> can use every operational screen but not Settings, Users or Import.
        </CardBody>
      </Card>

      <TableWrap>
        <Table>
          <thead><tr><Th>Email</Th><Th>Role</Th><Th>Last sign-in</Th><Th>Added</Th><Th /></tr></thead>
          <tbody>
            {users.map((u) => (
              <Tr key={u.id}>
                <Td>
                  <span className="font-medium">{u.email}</span>
                  {u.id === meId ? <Badge className="ml-2" tone="brand">You</Badge> : null}
                </Td>
                <Td>
                  <Select
                    value={u.role ?? "none"}
                    className="h-8 w-36 text-[13px]"
                    disabled={u.id === meId}
                    onChange={async (e) => after(await setUserRole(u.id, e.target.value as "admin" | "reviewer" | "none"))}
                  >
                    <option value="admin">Admin</option>
                    <option value="reviewer">Reviewer</option>
                    <option value="none">No access</option>
                  </Select>
                </Td>
                <Td className="whitespace-nowrap text-ink-600">{u.lastSignIn ? prettyDateTime(u.lastSignIn) : "Never"}</Td>
                <Td className="whitespace-nowrap text-ink-600">{prettyDateTime(u.createdAt)}</Td>
                <Td className="text-right">
                  {resetting === u.id ? (
                    <div className="flex items-center justify-end gap-2">
                      <Input type="password" value={password} onChange={(e) => setPassword(e.target.value)}
                        placeholder="New password" className="h-8 w-44 text-[13px]" autoFocus />
                      <Button size="sm" variant="primary" onClick={async () => {
                        after(await setUserPassword(u.id, password));
                        setPassword(""); setResetting(null);
                      }}>Set</Button>
                      <Button size="sm" onClick={() => { setResetting(null); setPassword(""); }}>Cancel</Button>
                    </div>
                  ) : (
                    <Button size="sm" onClick={() => setResetting(u.id)}>
                      <KeyRound className="h-4 w-4" strokeWidth={1.75} /> Set password
                    </Button>
                  )}
                </Td>
              </Tr>
            ))}
            {!users.length ? <Empty colSpan={5} /> : null}
          </tbody>
        </Table>
      </TableWrap>

      <p className="mt-3 text-xs text-ink-500">
        Three of these accounts previously signed in with Google, which this dashboard does not use. Set a password here
        and give it to them; they can change it themselves in Settings.
      </p>
    </>
  );
}
