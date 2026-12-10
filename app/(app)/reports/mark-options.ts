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

export const RETURN_CONDITIONS = ["Intact / Resellable", "Damaged", "Missing parts", "None"] as const;
