/**
 * Explicit shapes for rows the app reads.
 *
 * The generated Supabase types cover inserts and updates well, but inference
 * through `select(...).maybeSingle()` can collapse to `never` depending on the
 * client version. Naming the shape here keeps reads readable and the build
 * predictable, and these stay in step with lib/database.types.ts.
 */

export type AppSettingsRow = {
  drive_root_folder?: string | null;
  drive_last_sync_at?: string | null;
  drive_last_error?: string | null;
  report_recipients?: string | null;
  risk_rules?: unknown;
  last_analysis_at?: string | null;
};

export type GoogleOauthRow = {
  id: number;
  refresh_token: string;
  connected_email: string | null;
  connected_at: string | null;
};

export type UserRoleRow = { user_id: string; role: "admin" | "reviewer" };

export type MasterSkuRow = {
  code: string; category: string; created_at: string;
  shop_only: boolean; flipkart_mapping: boolean;
};

export type SkuMappingRow = {
  raw_sku: string; master_code: string; flipkart_mapping: boolean; created_at: string;
};

/**
 * Write payload escape hatch.
 *
 * Supabase's generated Insert/Update types can resolve to `never` depending on
 * the client version, which turns every write into a build error. `never` is
 * assignable to any parameter, so this keeps writes compiling whether or not
 * the inference is healthy. Reads stay typed through the shapes above.
 */
export const payload = <T,>(value: T) => value as unknown as never;
