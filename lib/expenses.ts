/**
 * The lists behind a manual expense.
 *
 * Only Personal is split for now, by whom the spend was for — everyone who
 * answers for a firm, plus the house itself. The shape is a map rather than
 * one list so another category can gain its own names later without touching
 * the form.
 */
export const SUB_CATEGORIES: Record<string, readonly string[]> = {
  Personal: ["Badal", "Pankaj", "Meghana", "Naitry", "Manasvi", "Home"],
};

export const subCategoriesFor = (category: string): readonly string[] =>
  SUB_CATEGORIES[category] ?? [];

/** Every name any category offers, for checking what a form sent back. */
export const ALL_SUB_CATEGORIES = Object.values(SUB_CATEGORIES).flat();
