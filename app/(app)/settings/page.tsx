import { CheckCircle2, CircleAlert, FolderOpen } from "lucide-react";
import { requireStaff } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { readConnection } from "@/lib/google";
import { mergeRules } from "@/lib/risk";
import type { AppSettingsRow } from "@/lib/rows";
import { prettyDateTime } from "@/lib/ist";
import { PageHeader } from "@/components/page-header";
import { Card, CardBody, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { PasswordCard } from "./password-card";
import { DriveCard } from "./drive-card";
import { TelegramCard, type TelegramMember } from "./telegram-card";
import { RiskRulesForm } from "./risk-rules-form";
import { SkuRules } from "./sku-rules";
import { PricingRules } from "./pricing-rules";
import { SyncSettlementButton } from "@/components/sync-settlement-button";

export const dynamic = "force-dynamic";

export default async function SettingsPage({ searchParams }: { searchParams: Promise<{ drive?: string; message?: string }> }) {
  const staff = await requireStaff();
  const sp = await searchParams;

  const supabase = await createClient();
  const { data } = await supabase.from("app_settings").select("*").eq("id", 1).maybeSingle();
  const settings = data as AppSettingsRow | null;
  const rules = mergeRules(settings?.risk_rules);

  // The generated row types do not resolve for this table, so the three
  // columns this card needs are named here rather than casting each read.
  type TeamRow = { name: string; telegram_chat_id: string | null; telegram_code: string | null };
  const { data: team } = await supabase.from("team_members")
    .select("name,telegram_chat_id,telegram_code").order("name")
    .overrideTypes<TeamRow[]>();
  const telegramMembers: TelegramMember[] = (team ?? []).map((m) => ({
    name: m.name,
    linked: Boolean(m.telegram_chat_id),
    code: m.telegram_code ?? null,
  }));

  // Only an admin can see or change the Drive connection.
  const connection = staff.isAdmin ? await readConnection().catch(() => null) : null;

  return (
    <>
      <PageHeader
        title="Settings"
        subtitle="Drive connection, risk rules and your sign-in password"
      />

      {sp.drive === "connected" && (
        <div className="mb-4 flex items-center gap-2 rounded-card border border-brand-200 bg-ok-bg px-4 py-3 text-[13px] text-ok">
          <CheckCircle2 className="h-4 w-4" strokeWidth={2} /> Google Drive is connected.
        </div>
      )}
      {sp.drive === "error" && (
        <div className="mb-4 flex items-start gap-2 rounded-card border border-orange-200 bg-danger-bg px-4 py-3 text-[13px] text-danger">
          <CircleAlert className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={2} />
          <span>{sp.message ?? "The Google connection did not complete."}</span>
        </div>
      )}
      {sp.drive === "forbidden" && (
        <div className="mb-4 rounded-card border border-orange-200 bg-danger-bg px-4 py-3 text-[13px] text-danger">
          Only an administrator can change the Google Drive connection.
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <FolderOpen className="h-4 w-4 text-ink-500" strokeWidth={1.75} /> Google Drive
            </CardTitle>
            {connection?.connected_email
              ? <Badge tone="ok">Connected</Badge>
              : <Badge tone="warn">Not connected</Badge>}
          </CardHeader>
          <CardBody>
            <DriveCard
              isAdmin={staff.isAdmin}
              email={connection?.connected_email ?? null}
              connectedAt={connection?.connected_at ? prettyDateTime(connection.connected_at) : null}
              rootFolder={settings?.drive_root_folder ?? "ORDER DATA"}
            />
          </CardBody>
        </Card>

        {staff.isAdmin && (
          <Card>
            <CardHeader><CardTitle>Marketplace payment files</CardTitle></CardHeader>
            <CardBody className="space-y-3">
              <p className="text-[13px] leading-relaxed text-ink-600">
                Reads every settlement file in <strong className="text-ink-800">PAYMENT DATA</strong> again with
                this app&rsquo;s own parser. It keeps commission, fixed fee and collection fee apart, reads both
                sides of a return rather than the refund alone, and takes the settlement figure each file states
                instead of adding the parts up. The same payment often reaches Drive twice &mdash; once in a
                daily folder, once in the month&rsquo;s file &mdash; and only one copy is kept.
              </p>
              <SyncSettlementButton />
              <p className="text-xs leading-relaxed text-ink-500">
                Safe to run at any time, and safe to run twice: a file that is read again replaces its own
                earlier rows rather than adding to them. There are several hundred files, so the first full run
                takes some minutes &mdash; leave this page open while the count climbs.
              </p>
            </CardBody>
          </Card>
        )}

        <Card>
          <CardHeader><CardTitle>Sign-in password</CardTitle></CardHeader>
          <CardBody>
            <p className="mb-3 text-[13px] text-ink-500">
              The dashboard opens with your email and this password. Changing it signs out nobody else.
            </p>
            <PasswordCard />
          </CardBody>
        </Card>
      </div>

      <div className="mt-4">
        <TelegramCard members={telegramMembers} />
      </div>

      <Card className="mt-4">
        <CardHeader>
          <CardTitle>Risk scoring rules</CardTitle>
          <span className="text-[11px] text-ink-500">Advisory only &middot; staff always decide</span>
        </CardHeader>
        <CardBody>
          <RiskRulesForm rules={rules} canEdit={staff.isAdmin} />
        </CardBody>
      </Card>

      <Card className="mt-4">
        <CardHeader><CardTitle>SKU listing and suffix rules</CardTitle></CardHeader>
        <CardBody><SkuRules /></CardBody>
      </Card>

      <Card className="mb-4">
        <CardHeader><CardTitle>Pricing rules</CardTitle></CardHeader>
        <CardBody><PricingRules /></CardBody>
      </Card>
    </>
  );
}
