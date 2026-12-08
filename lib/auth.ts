import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";

export type Staff = { id: string; email: string; role: "admin" | "reviewer" | null; isAdmin: boolean };

/** The signed-in user plus their role, or null when signed out. */
export async function getStaff(): Promise<Staff | null> {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return null;
  const { data } = await supabase.from("user_roles").select("role").eq("user_id", user.id);
  const roles = ((data ?? []) as { role: "admin" | "reviewer" }[]).map((r) => r.role);
  const role = roles.includes("admin") ? "admin" : roles.includes("reviewer") ? "reviewer" : null;
  return { id: user.id, email: user.email ?? "", role, isAdmin: role === "admin" };
}

/** Use at the top of every protected page and server action. */
export async function requireStaff(): Promise<Staff> {
  const staff = await getStaff();
  if (!staff) redirect("/login");
  if (!staff.role) redirect("/no-access");
  return staff;
}

export async function requireAdmin(): Promise<Staff> {
  const staff = await requireStaff();
  if (!staff.isAdmin) throw new Error("Admin access required.");
  return staff;
}
