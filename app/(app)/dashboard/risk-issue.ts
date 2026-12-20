/**
 * The one line that names a flagged order.
 *
 * It is both the ticket's subject and the key the dashboard uses to recognise
 * a ticket already raised, so the two must be written in exactly one place.
 */
export function riskIssue(level: string, reasons: unknown): string {
  const list = Array.isArray(reasons) ? (reasons as string[]) : [];
  const head = level === "RED" ? "High risk" : "Review";
  return `${head}: ${list[0] ?? "flagged before dispatch"}`;
}
