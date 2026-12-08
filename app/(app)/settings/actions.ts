"use server";
import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { DEFAULT_RULES, type RiskRules } from "@/lib/risk";
import { payload } from "@/lib/rows";

const NUMERIC_KEYS = Object.keys(DEFAULT_RULES) as (keyof RiskRules)[];

export async function saveRiskRules(form: FormData): Promise<{ ok: boolean; message: string }> {
  try {
    await requireAdmin();
  } catch {
    return { ok: false, message: "Only an administrator can change these rules." };
  }

  const rules: Partial<RiskRules> = {};
  for (const key of NUMERIC_KEYS) {
    const raw = form.get(key);
    if (raw === null) continue;
    const value = Number(String(raw));
    if (!Number.isFinite(value) || value < 0) return { ok: false, message: `"${key}" must be a number of zero or more.` };
    rules[key] = value;
  }
  if ((rules.yellow ?? 0) > (rules.red ?? 0)) {
    return { ok: false, message: "The REVIEW score must not be higher than the HIGH RISK score." };
  }
  if ((rules.addressSimilarity ?? 0.75) < 0.5 || (rules.addressSimilarity ?? 0.75) > 1) {
    return { ok: false, message: "Address match strictness must be between 0.5 and 1.0." };
  }

  const supabase = await createClient();
  const { error } = await supabase
    .from("app_settings")
    .update(payload({ risk_rules: rules, updated_at: new Date().toISOString() }))
    .eq("id", 1);
  if (error) return { ok: false, message: error.message };

  revalidatePath("/settings");
  revalidatePath("/dashboard");
  return { ok: true, message: "Risk rules saved. New scores apply from the next Drive sync." };
}

export async function saveDriveRoot(form: FormData): Promise<{ ok: boolean; message: string }> {
  try {
    await requireAdmin();
  } catch {
    return { ok: false, message: "Only an administrator can change this." };
  }
  const folder = String(form.get("drive_root_folder") ?? "").trim();
  if (!folder || folder.length > 120) return { ok: false, message: "Enter the Drive folder name." };

  const supabase = await createClient();
  const { error } = await supabase
    .from("app_settings")
    .update(payload({ drive_root_folder: folder, updated_at: new Date().toISOString() }))
    .eq("id", 1);
  if (error) return { ok: false, message: error.message };

  revalidatePath("/settings");
  return { ok: true, message: "Drive root folder saved." };
}
