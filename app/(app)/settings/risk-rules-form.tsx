"use client";
import { useState } from "react";
import { RULE_LABELS, type RiskRules } from "@/lib/risk";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { saveRiskRules } from "./actions";
import { useSaveNote } from "@/components/ui/save-note";

const THRESHOLDS: (keyof RiskRules)[] = ["yellow", "red"];
const POINTS: (keyof RiskRules)[] = [
  "sameAddress", "sameAddressExtra", "sameNamePin", "sameNameElsewhere",
  "codPoints", "codMultiple", "highQty", "duplicateOrder", "sameAwb",
  "sameSkuAddress", "incomplete",
];
const TUNING: (keyof RiskRules)[] = ["highQtyThreshold", "addressSimilarity", "windowDays"];

export function RiskRulesForm({ rules, canEdit }: { rules: RiskRules; canEdit: boolean }) {
  const [busy, setBusy] = useState(false);
  const [note, setNote, flash] = useSaveNote();

  async function onSubmit(form: FormData) {
    setBusy(true);
    setNote(null);
    const result = await saveRiskRules(form);
    setNote({ ok: result.ok, text: result.message });
    setBusy(false);
  }

  const group = (keys: (keyof RiskRules)[], heading: string) => (
    <div>
      <h4 className="mb-2 text-[11px] font-semibold uppercase tracking-[0.07em] text-ink-500">{heading}</h4>
      <div className="space-y-2">
        {keys.map((key) => (
          <div key={key} className="flex items-center justify-between gap-4">
            <label htmlFor={key} className="text-[13px] leading-snug text-ink-700">{RULE_LABELS[key]}</label>
            <Input
              id={key} name={key} type="number"
              step={key === "addressSimilarity" ? "0.05" : "1"}
              min={key === "addressSimilarity" ? 0.5 : 0}
              max={key === "addressSimilarity" ? 1 : undefined}
              defaultValue={String(rules[key])}
              disabled={!canEdit}
              className="h-8 w-24 shrink-0 text-right tabular"
            />
          </div>
        ))}
      </div>
    </div>
  );

  return (
    <form action={onSubmit}>
      <div className="grid gap-6 lg:grid-cols-3">
        {group(THRESHOLDS, "Thresholds")}
        {group(POINTS, "Points")}
        {group(TUNING, "Tuning")}
      </div>
      {flash}
      {note ? (
        <p className={note.ok ? "mt-4 text-[13px] text-ok" : "mt-4 text-[13px] text-danger"}>{note.text}</p>
      ) : null}
      {canEdit ? (
        <div className="mt-5 flex items-center gap-3 border-t border-ink-100 pt-4">
          <Button type="submit" variant="primary" disabled={busy}>{busy ? "Saving…" : "Save settings"}</Button>
          <span className="text-xs text-ink-500">Scores are recalculated on the next Drive sync. Stored scores are never rewritten.</span>
        </div>
      ) : (
        <p className="mt-4 text-xs text-ink-500">Only an administrator can change these rules.</p>
      )}
    </form>
  );
}
