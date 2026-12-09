"use server";
import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";

type Result = { ok: boolean; message: string };

/**
 * user_roles has no write policy for signed-in users on purpose, so role
 * changes run through the service role after an admin check here.
 */
export async function setUserRole(userId: string, role: "admin" | "reviewer" | "none"): Promise<Result> {
  const me = await requireAdmin();
  if (userId === me.id && role !== "admin") {
    return { ok: false, message: "You cannot remove your own admin access." };
  }

  const admin = createAdminClient() as unknown as {
    from: (t: string) => {
      delete: () => { eq: (c: string, v: string) => Promise<{ error: { message: string } | null }> };
      insert: (rows: unknown) => Promise<{ error: { message: string } | null }>;
    };
  };

  const removed = await admin.from("user_roles").delete().eq("user_id", userId);
  if (removed.error) return { ok: false, message: removed.error.message };
  if (role === "none") {
    revalidatePath("/users");
    return { ok: true, message: "Access removed." };
  }

  const added = await admin.from("user_roles").insert([{ user_id: userId, role }]);
  if (added.error) return { ok: false, message: added.error.message };
  revalidatePath("/users");
  return { ok: true, message: `Role set to ${role}.` };
}

/** For the accounts that only ever signed in with Google and have no password yet. */
export async function setUserPassword(userId: string, password: string): Promise<Result> {
  await requireAdmin();
  if (password.length < 8) return { ok: false, message: "Use at least 8 characters." };

  const admin = createAdminClient();
  const { error } = await admin.auth.admin.updateUserById(userId, { password });
  if (error) return { ok: false, message: error.message };
  return { ok: true, message: "Password set. Tell them to sign in with it and change it in Settings." };
}
