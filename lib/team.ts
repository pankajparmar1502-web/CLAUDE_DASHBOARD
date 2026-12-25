/**
 * The people this breakdown covers, in the order they are shown.
 *
 * Kept as a list rather than read from the attendance roster, because the
 * roster also holds people who are not part of this breakdown, and a name here
 * carries how it is actually said in the shop.
 */
export const TEAM = [
  { key: "Pankaj", label: "Pankaj" },
  { key: "Badal", label: "Badal" },
  { key: "Komal", label: "Komal ben" },
  { key: "Manasvi", label: "Manasvi" },
  { key: "Meghana", label: "Meghana" },
  { key: "Naitry", label: "Naitry" },
  { key: "Shakil", label: "Shakil bhai" },
] as const;

/**
 * Who raises which kind of ticket.
 *
 * A ticket with no owner is everybody's and nobody's: 267 open ones sat in a
 * single list with no way to tell whose they were.
 */
export const TICKET_OWNERS: Record<string, string> = {
  "High risk": "Badal",
  "Reverse shipping": "Manasvi",
  "Commission": "Manasvi",
  "Fixed fee": "Manasvi",
  "Return claim": "Manasvi",
};

export const FREQUENCIES = ["Daily", "Weekly", "Monthly", "Per order", "As needed"] as const;
export type Frequency = (typeof FREQUENCIES)[number];

/**
 * How many times a week something comes round. Per-order and as-needed work
 * has no fixed count, so it is left out of the weekly total rather than
 * guessed at — a made-up number there would quietly distort who looks busy.
 */
const PER_WEEK: Record<string, number | null> = {
  Daily: 7,
  Weekly: 1,
  Monthly: 12 / 52,
  "Per order": null,
  "As needed": null,
};

export const weeklyMinutes = (minutes: number | null, frequency: string): number | null => {
  const times = PER_WEEK[frequency];
  if (minutes == null || times == null) return null;
  return minutes * times;
};

/** "1 h 45 m", "40 m", or a dash when there is nothing to show. */
export function readMinutes(total: number | null): string {
  if (total == null || !Number.isFinite(total)) return "—";
  const m = Math.round(total);
  if (m < 60) return `${m} m`;
  const h = Math.floor(m / 60);
  const rest = m % 60;
  return rest ? `${h} h ${rest} m` : `${h} h`;
}
