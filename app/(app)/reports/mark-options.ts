/**
 * The vocabularies the cancel and return forms offer.
 *
 * These live apart from actions.ts on purpose: that file is "use server", and
 * every export of a server module becomes an action reference on the client —
 * so a constant exported from there arrives in the browser as a function stub
 * rather than an array, and the form crashes the moment it maps over it.
 */
export const CANCEL_REASONS = ["Cancelled by customer / marketplace", "Non-serviceable zone"] as const;

export const RETURN_TYPES = [
  { value: "RTO", label: "RTO — never delivered" },
  { value: "CUSTOMER_RETURN", label: "Customer return" },
] as const;

export const RETURN_REASONS = ["None", "Customer refused delivery", "Defective / Wrong item", "Missing", "Customer return"] as const;

export const RETURN_CONDITIONS = [
  "Intact / Resellable", "Damaged", "Missing parts", "Wrong product returned", "None",
] as const;

/**
 * The conditions worth claiming for.
 *
 * A parcel that comes back damaged, short of parts, or holding something else
 * entirely is a loss the marketplace is answerable for. Marking it here is
 * what puts the order in front of the person who files the claim.
 */
export const CLAIMABLE_CONDITIONS: readonly string[] = [
  "Damaged", "Missing parts", "Wrong product returned",
];
