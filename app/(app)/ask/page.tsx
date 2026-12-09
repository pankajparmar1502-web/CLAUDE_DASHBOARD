import { requireStaff } from "@/lib/auth";
import { PageHeader } from "@/components/page-header";
import { SNAPSHOT_DAYS } from "@/lib/assistant";
import { AskView } from "./ask-view";

export const dynamic = "force-dynamic";

export default async function AskPage() {
  await requireStaff();
  return (
    <>
      <PageHeader
        title="Ask AI"
        subtitle={`Questions about the last ${SNAPSHOT_DAYS} days of dispatches, answered from the same figures the screens show.`}
      />
      <AskView days={SNAPSHOT_DAYS} />
    </>
  );
}
