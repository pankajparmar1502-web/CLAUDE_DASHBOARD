import { PageHeader } from "@/components/page-header";
import { Card, CardBody } from "@/components/ui/card";
import { requireStaff } from "@/lib/auth";

export const dynamic = "force-dynamic";

export default async function Page() {
  await requireStaff();
  return (
    <>
      <PageHeader title="Inventory" subtitle="Stock computed from purchases, dispatches and returns" />
      <Card>
        <CardBody>
          <p className="py-14 text-center text-sm text-ink-500">
            This screen is next in the build queue. Your data is already loaded and waiting for it.
          </p>
        </CardBody>
      </Card>
    </>
  );
}
