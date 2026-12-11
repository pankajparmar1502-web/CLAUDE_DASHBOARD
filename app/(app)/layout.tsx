import { redirect } from "next/navigation";
import { Sidebar } from "@/components/sidebar";
import { getStaff } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const staff = await getStaff();
  if (!staff) redirect("/login");
  if (!staff.role) redirect("/no-access");

  const supabase = await createClient();
  const { count } = await supabase
    .from("orders")
    .select("id", { count: "exact", head: true })
    .eq("review_status", "PENDING")
    .in("risk_level", ["RED", "YELLOW"]);

  return (
    <div className="min-h-screen">
      <Sidebar email={staff.email} isAdmin={staff.isAdmin} reviewCount={count ?? 0} />
      <main className="lg:pl-64">
        <div className="mx-auto max-w-[1600px] px-4 pb-20 pt-[4.5rem] sm:px-6 lg:px-8 lg:pt-8">{children}</div>
      </main>
    </div>
  );
}
