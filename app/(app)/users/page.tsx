import { redirect } from "next/navigation";
import { requireStaff } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { UsersView, type UserRow } from "./users-view";

export const dynamic = "force-dynamic";

export default async function UsersPage() {
  const me = await requireStaff();
  if (!me.isAdmin) redirect("/dashboard");

  const admin = createAdminClient();
  const { data: list } = await admin.auth.admin.listUsers({ page: 1, perPage: 200 });

  const reader = admin as unknown as {
    from: (t: string) => { select: (c: string) => Promise<{ data: { user_id: string; role: string }[] | null }> };
  };
  const { data: roles } = await reader.from("user_roles").select("user_id,role");
  const roleByUser = new Map((roles ?? []).map((r) => [r.user_id, r.role]));

  const users: UserRow[] = (list?.users ?? []).map((u) => ({
    id: u.id,
    email: u.email ?? "",
    role: (roleByUser.get(u.id) as "admin" | "reviewer" | undefined) ?? null,
    hasPassword: !!u.user_metadata && u.app_metadata?.provider === "email" ? true : false,
    lastSignIn: u.last_sign_in_at ?? null,
    createdAt: u.created_at,
  }));

  return <UsersView users={users} meId={me.id} />;
}
