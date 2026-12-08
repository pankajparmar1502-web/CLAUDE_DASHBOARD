import { PageHeader } from "@/components/page-header";
import { Card, CardBody } from "@/components/ui/card";
import { requireStaff } from "@/lib/auth";

export const dynamic = "force-dynamic";

export default async function Page() {
  await requireStaff();
  return (
    <>
      <PageHeader title="Meesho Catalog" subtitle="Catalog status and stock by seller account" />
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
