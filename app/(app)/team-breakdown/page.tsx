import { requireStaff } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { readAll } from "@/lib/orders";
import { PageHeader } from "@/components/page-header";
import { TeamBreakdownView, type ResponsibilityRow } from "./team-view";

export const dynamic = "force-dynamic";

export default async function TeamBreakdownPage() {
  await requireStaff();
  const supabase = await createClient();

  const rows = await readAll<ResponsibilityRow>((a, b) =>
    supabase.from("team_responsibilities")
      .select("id,member,title,description,minutes,frequency")
      .order("member").order("sort_order").order("title").range(a, b));

  return (
    <>
      <PageHeader
        title="Team Breakdown"
        subtitle="Who is responsible for what, how long one round takes and how often it comes round."
      />
      <TeamBreakdownView rows={rows} />
    </>
  );
}
