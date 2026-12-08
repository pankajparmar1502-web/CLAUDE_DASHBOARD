"use server";
import { revalidatePath } from "next/cache";
import { requireStaff } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { payload } from "@/lib/rows";

const FIRMS = ["Krishivanta", "Vrikshaa", "Evergreen Agro And Gardening Mall", "Baghban Mart", "Vanyora"];
const CATEGORIES = ["One Time Capital Cost", "Fuel", "Packaging Material", "Staff Salary & Expenses", "Purchase", "Repayment", "Courier / Freight Charges", "Maintenance & Repairs", "Personal"];
const MODES = ["NEFT", "Credit Card", "GPay", "Other", "Cash", "UPI / GPay / PhonePe", "Net Banking (NEFT/RTGS/IMPS)", "Debit/Credit Card", "Cheque"];

export async function saveExpense(form: FormData): Promise<{ ok: boolean; message: string }> {
  const staff = await requireStaff();
  const firm = String(form.get("firm") ?? "");
  const category = String(form.get("category") ?? "");
  const payment_mode = String(form.get("payment_mode") ?? "");
  const amount = Number(form.get("amount") ?? 0);
  const expense_date = String(form.get("expense_date") ?? "");

  if (!FIRMS.includes(firm)) return { ok: false, message: "Choose which firm paid." };
  if (!CATEGORIES.includes(category)) return { ok: false, message: "Choose a category." };
  if (!MODES.includes(payment_mode)) return { ok: false, message: "Choose a payment mode." };
  if (!Number.isFinite(amount) || amount <= 0) return { ok: false, message: "Enter an amount above zero." };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(expense_date)) return { ok: false, message: "Choose a date." };

  const supabase = await createClient();
  const { error } = await supabase.from("expenses").insert(payload({
    expense_date, firm, category, payment_mode, amount,
    paid_to: String(form.get("paid_to") ?? "").trim(),
    bill_number: String(form.get("bill_number") ?? "").trim(),
    remark: String(form.get("remark") ?? "").trim(),
    created_by: staff.id,
  }));
  if (error) return { ok: false, message: error.message };
  revalidatePath("/finance");
  return { ok: true, message: "Expense saved." };
}

export async function deleteExpense(id: string): Promise<{ ok: boolean; message: string }> {
  await requireStaff();
  const supabase = await createClient();
  const { error } = await supabase.from("expenses").delete().eq("id", id);
  if (error) return { ok: false, message: error.message };
  revalidatePath("/finance");
  return { ok: true, message: "Expense deleted." };
}

/** Writes the category's margins and pushes the business margin onto its SKUs in one transaction. */
export async function applyCategoryMargin(category: string, margin: number, mappingMargin: number): Promise<{ ok: boolean; message: string }> {
  await requireStaff();
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("apply_category_margin" as never, {
    _category: category, _margin: margin, _mapping_margin: mappingMargin, _only_default: false,
  } as never);
  if (error) return { ok: false, message: error.message };
  revalidatePath("/finance");
  return { ok: true, message: `${category}: ${Number(data ?? 0)} SKU prices updated.` };
}
