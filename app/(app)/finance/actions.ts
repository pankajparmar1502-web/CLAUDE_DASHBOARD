"use server";
import { revalidatePath } from "next/cache";
import { requireStaff } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { payload } from "@/lib/rows";
import { subCategoriesFor } from "@/lib/expenses";
import { ALL_FIRMS } from "@/lib/firms";
import { applyPurchase } from "@/lib/purchase-apply";

// One list, in lib/firms.ts. This copy had "Vrikshaa" where every row in the
// database says "Vrikshaaa", so a payment from that firm was refused.
const FIRMS: readonly string[] = ALL_FIRMS;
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

  // Only the names the chosen category actually offers, so a stale form cannot
  // file a Personal spend under a name from somewhere else.
  const offered = subCategoriesFor(category);
  const picked = String(form.get("sub_category") ?? "").trim();
  if (offered.length && !picked) return { ok: false, message: `Choose who this ${category.toLowerCase()} spend was for.` };
  if (picked && !offered.includes(picked)) return { ok: false, message: "That is not one of the choices." };
  const sub_category = offered.length ? picked : null;

  const supabase = await createClient();
  const { error } = await supabase.from("expenses").insert(payload({
    expense_date, firm, category, sub_category, payment_mode, amount,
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

/**
 * One SKU's pricing inputs. The selling price is never stored: it is worked
 * out from these every time it is shown, so a change here moves the price on
 * the Finance table and in the Listing Kit together and they cannot drift
 * apart.
 */
export async function savePricing(input: {
  sku: string; purchase_cost: string; gst_percent: string; hsn_code: string;
  transport_cost: string; advertisement_percent: string; margin_percent: string;
}): Promise<{ ok: boolean; message: string }> {
  await requireStaff();
  const sku = input.sku.trim();
  if (!sku) return { ok: false, message: "Which SKU?" };

  const num = (v: string, name: string, max = 100000) => {
    const n = Number(String(v).trim());
    if (!Number.isFinite(n) || n < 0) return `${name} must be a number, zero or more`;
    if (n > max) return `${name} looks too large`;
    return n;
  };

  const purchase = num(input.purchase_cost, "Purchase cost");
  const gst = num(input.gst_percent, "GST %", 100);
  const transport = num(input.transport_cost, "Transport");
  const ads = num(input.advertisement_percent, "Advertisement %", 100);
  const margin = num(input.margin_percent, "Margin %", 100);
  for (const v of [purchase, gst, transport, ads, margin]) {
    if (typeof v === "string") return { ok: false, message: v };
  }
  // Past this point the price formula divides by (1 − (ads + margin) / 100).
  if ((ads as number) + (margin as number) >= 100) {
    return { ok: false, message: "Advertisement % and margin % together must stay under 100, or there is no price that covers them." };
  }

  const supabase = await createClient();
  const { error } = await supabase.from("sku_pricing").upsert(payload({
    sku,
    purchase_cost: purchase as number,
    gst_percent: gst as number,
    hsn_code: input.hsn_code.trim(),
    transport_cost: transport as number,
    advertisement_percent: ads as number,
    margin_percent: margin as number,
  }), { onConflict: "sku" });
  if (error) return { ok: false, message: error.message };

  revalidatePath("/finance");
  revalidatePath("/listing-kit");
  revalidatePath("/skus");
  return { ok: true, message: "Pricing saved." };
}

/**
 * Approving, or turning down, an expense someone recorded on their phone.
 *
 * Only the firm's owner may decide — and Pankaj, who answers for all of them.
 * An expense stays in the table either way: a rejected one is a question that
 * was asked and answered, and deleting it loses that.
 */
export async function decideExpense(id: string, approve: boolean): Promise<{ ok: boolean; message: string }> {
  const staff = await requireStaff();

  const supabase = await createClient();
  // The generated row type does not carry the columns added later, so the
  // three this needs are named here.
  const { data } = await supabase.from("expenses").select("firm,status,amount").eq("id", id).maybeSingle();
  const row = data as { firm: string; status: string; amount: number } | null;
  if (!row) return { ok: false, message: "That expense is gone." };
  if (row.status !== "Pending") return { ok: false, message: "That one has already been decided." };

  const { error } = await supabase.from("expenses").update(payload({
    status: approve ? "Approved" : "Rejected",
    approved_by: staff.email,
    approved_at: new Date().toISOString(),
  })).eq("id", id);
  if (error) return { ok: false, message: error.message };

  revalidatePath("/finance");
  return { ok: true, message: approve ? "Approved." : "Turned down." };
}

/* ------------------------------------------------------------------ *
 * Money between the firms
 * ------------------------------------------------------------------ */

export async function saveTransfer(form: FormData): Promise<{ ok: boolean; message: string }> {
  await requireStaff();

  const from_firm = String(form.get("from_firm") ?? "");
  const to_firm = String(form.get("to_firm") ?? "");
  const amount = Number(form.get("amount") ?? 0);
  const transfer_date = String(form.get("transfer_date") ?? "");

  if (!FIRMS.includes(from_firm)) return { ok: false, message: "Choose which firm paid." };
  if (!FIRMS.includes(to_firm)) return { ok: false, message: "Choose which firm received it." };
  if (from_firm === to_firm) return { ok: false, message: "Those are the same firm." };
  if (!Number.isFinite(amount) || amount <= 0) return { ok: false, message: "Enter an amount above zero." };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(transfer_date)) return { ok: false, message: "Choose a date." };

  const supabase = await createClient();
  const { error } = await supabase.from("firm_transfers").insert(payload({
    transfer_date, from_firm, to_firm, amount,
    note: String(form.get("note") ?? "").trim(),
    payment_mode: String(form.get("payment_mode") ?? "NEFT"),
    // Entered on this screen by the person who approves anyway.
    status: "Approved", approved_at: new Date().toISOString(), source: "dashboard",
  }));
  if (error) return { ok: false, message: error.message };

  revalidatePath("/finance");
  return { ok: true, message: "Recorded." };
}

export async function decideTransfer(id: string, approve: boolean): Promise<{ ok: boolean; message: string }> {
  const staff = await requireStaff();
  const supabase = await createClient();

  const { data } = await supabase.from("firm_transfers").select("status").eq("id", id).maybeSingle();
  const row = data as { status: string } | null;
  if (!row) return { ok: false, message: "That transfer is gone." };
  if (row.status !== "Pending") return { ok: false, message: "That one has already been decided." };

  const { error } = await supabase.from("firm_transfers").update(payload({
    status: approve ? "Approved" : "Rejected",
    approved_by: staff.email,
    approved_at: new Date().toISOString(),
  })).eq("id", id);
  if (error) return { ok: false, message: error.message };

  revalidatePath("/finance");
  return { ok: true, message: approve ? "Approved." : "Turned down." };
}

export async function deleteTransfer(id: string): Promise<{ ok: boolean; message: string }> {
  await requireStaff();
  const supabase = await createClient();
  const { error } = await supabase.from("firm_transfers").delete().eq("id", id);
  if (error) return { ok: false, message: error.message };
  revalidatePath("/finance");
  return { ok: true, message: "Removed." };
}

/**
 * Approve a purchase together with what it bought.
 *
 * The questions are asked here rather than after the fact: this is the last
 * moment anyone still knows how many bags came off the tempo.
 */
export async function approvePurchase(
  expenseId: string,
  lines: { sku: string; qty: number; purchase_price: number | null; transport: number | null; opening_stock: number | null }[],
  /*
   * Stock already counted, this is only the money. Goods bought on credit are
   * put on the shelf the day they arrive; the payment follows weeks later.
   * Stocking them again on the day of payment would double the count, so this
   * approves the spend and leaves the shelf alone.
   */
  paymentOnly = false,
): Promise<{ ok: boolean; message: string }> {
  const staff = await requireStaff();
  const supabase = await createClient();

  const { data } = await supabase.from("expenses")
    .select("status,category,expense_date,remark").eq("id", expenseId).maybeSingle();
  const row = data as { status: string; category: string; expense_date: string; remark: string | null } | null;
  if (!row) return { ok: false, message: "That expense is gone." };
  if (row.status !== "Pending") return { ok: false, message: "That one has already been decided." };

  if (paymentOnly) {
    const note = "Payment for stock already received — stock not counted again.";
    const { error: payError } = await supabase.from("expenses").update(payload({
      status: "Approved", approved_by: staff.email, approved_at: new Date().toISOString(),
      remark: row.remark ? `${row.remark} · ${note}` : note,
    })).eq("id", expenseId);
    if (payError) return { ok: false, message: payError.message };
    revalidatePath("/finance");
    return { ok: true, message: "Approved · paid for earlier stock, nothing added" };
  }

  const clean = lines.filter((l) => l.sku.trim() && Number(l.qty) > 0);
  if (!clean.length) return { ok: false, message: "Add at least one SKU with a quantity." };

  // Written first, so an approval that fails halfway leaves the answers behind
  // rather than asking for them again.
  await supabase.from("purchase_lines").delete().eq("expense_id", expenseId);
  const { error: lineError } = await supabase.from("purchase_lines").insert(
    clean.map((l) => payload({
      expense_id: expenseId, sku: l.sku.trim(), qty: Number(l.qty),
      purchase_price: l.purchase_price, transport: l.transport,
      opening_stock: l.opening_stock,
    })),
  );
  if (lineError) return { ok: false, message: lineError.message };

  const done = await applyPurchase(expenseId, row.expense_date);

  const { error } = await supabase.from("expenses").update(payload({
    status: "Approved", approved_by: staff.email, approved_at: new Date().toISOString(),
  })).eq("id", expenseId);
  if (error) return { ok: false, message: error.message };

  revalidatePath("/finance");
  revalidatePath("/inventory");
  return {
    ok: true,
    message: [
      `Approved · ${done.stocked} ${done.stocked === 1 ? "SKU" : "SKUs"} stocked`,
      done.priced ? `${done.priced} priced` : null,
      done.started.length ? `tracking started for ${done.started.join(", ")}` : null,
    ].filter(Boolean).join(" · "),
  };
}
