import { getStaff } from "@/lib/auth";
import { SignOutButton } from "@/components/sign-out-button";

export const dynamic = "force-dynamic";

export default async function NoAccess() {
  const staff = await getStaff();
  return (
    <div className="flex min-h-screen items-center justify-center p-6">
      <div className="max-w-md text-center">
        <h1 className="text-xl font-semibold text-ink-900">Waiting for access</h1>
        <p className="mt-2 text-sm text-ink-600">
          You are signed in as {staff?.email ?? "this account"}. An administrator needs to give you
          access from the Users page before the dashboard opens.
        </p>
        <div className="mt-5"><SignOutButton /></div>
      </div>
    </div>
  );
}
