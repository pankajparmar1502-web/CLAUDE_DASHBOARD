/**
 * The lists behind a manual expense.
 *
 * Only Personal is split for now, by whom the spend was for — everyone who
 * answers for a firm, plus the house itself. The shape is a map rather than
 * one list so another category can gain its own names later without touching
 * the form.
 */
const PEOPLE = ["Badal", "Pankaj", "Meghana", "Naitry", "Manasvi", "Home"] as const;

export const SUB_CATEGORIES: Record<string, readonly string[]> = {
  Personal: PEOPLE,
  // A repayment is one person's borrowing being paid back, so it belongs to
  // someone the same way a personal spend does.
  Repayment: PEOPLE,
};

/**
 * The categories that are somebody's own money rather than the business's.
 *
 * They stay in the table — the money did leave the account — but they are
 * counted apart, or what the shop is said to cost is wrong.
 */
export const PERSONAL_KINDS = ["Personal", "Repayment"];
export const isPersonal = (category: string) => PERSONAL_KINDS.includes(category);

export const subCategoriesFor = (category: string): readonly string[] =>
  SUB_CATEGORIES[category] ?? [];

/** Every name any category offers, for checking what a form sent back. */
export const ALL_SUB_CATEGORIES = Object.values(SUB_CATEGORIES).flat();
