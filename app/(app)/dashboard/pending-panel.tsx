"use client";
import { useState } from "react";
import Link from "next/link";
import { TabStrip } from "@/components/ui/tabs";
import { Card, CardBody } from "@/components/ui/card";
import { RiskBadge } from "@/components/ui/badge";
import { TableWrap, Table, Th, Td, Tr, Empty } from "@/components/ui/table";
import { rupees } from "@/lib/utils";

export type PendingOrder = {
  id: string; order_number: string; customer_name: string | null;
  city: string | null; state: string | null; sku: string | null;
  amount: number; risk_level: string; risk_score: number; payment: string;
};

export function PendingPanel({ pending, openTickets }: { pending: PendingOrder[]; openTickets: number }) {
  const [tab, setTab] = useState<"pending" | "tickets">("pending");

  return (
    <Card>
      <CardBody className="pb-0">
        <TabStrip
          value={tab}
          onChange={setTab}
          tabs={[
            { value: "pending", label: "Review before dispatch", count: pending.length },
            { value: "tickets", label: "Suspicious order tickets", count: openTickets },
          ]}
        />
      </CardBody>

      {tab === "pending" ? (
        pending.length === 0 ? (
          <CardBody>
            <p className="py-10 text-center text-sm text-ink-500">No flagged orders waiting for review.</p>
          </CardBody>
        ) : (
          <CardBody className="pt-4">
            <TableWrap inset className="border-0">
              <Table>
                <thead>
                  <tr>
                    <Th>Order no.</Th><Th>Customer</Th><Th>City / State</Th><Th>SKU</Th>
                    <Th className="text-right">Amount</Th><Th>Payment</Th><Th>Risk</Th><Th className="text-right">Score</Th>
                  </tr>
                </thead>
                <tbody>
                  {pending.slice(0, 25).map((o) => (
                    <Tr key={o.id}>
                      <Td><Link href={`/reports?q=${encodeURIComponent(o.order_number)}`} className="sku text-brand-700 hover:underline">{o.order_number}</Link></Td>
                      <Td>{o.customer_name ?? "—"}</Td>
                      <Td className="text-ink-600">{[o.city, o.state].filter(Boolean).join(", ") || "—"}</Td>
                      <Td><span className="sku">{o.sku ?? "—"}</span></Td>
                      <Td className="tabular text-right">{rupees(o.amount)}</Td>
                      <Td className="text-ink-600">{o.payment}</Td>
                      <Td><RiskBadge level={o.risk_level} /></Td>
                      <Td className="tabular text-right font-medium">{o.risk_score}</Td>
                    </Tr>
                  ))}
                  {pending.length === 0 ? <Empty colSpan={8} /> : null}
                </tbody>
              </Table>
            </TableWrap>
            {pending.length > 25 ? (
              <p className="pt-3 text-center text-xs text-ink-500">
                Showing the first 25 of {pending.length.toLocaleString("en-IN")}.{" "}
                <Link href="/reports?risk=RED" className="text-brand-700 hover:underline">See all in Reports</Link>
              </p>
            ) : null}
          </CardBody>
        )
      ) : (
        <CardBody>
          <p className="py-10 text-center text-sm text-ink-500">
            {openTickets > 0
              ? <>There {openTickets === 1 ? "is" : "are"} {openTickets.toLocaleString("en-IN")} open ticket{openTickets === 1 ? "" : "s"}. </>
              : "No open tickets. "}
            <Link href="/reports?tab=tickets" className="text-brand-700 hover:underline">Open the ticket list</Link>
          </p>
        </CardBody>
      )}
    </Card>
  );
}
