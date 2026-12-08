const RULES: { title: string; body: string }[] = [
  { title: "Single listing — Master SKU", body: "For example (I) 16 MM HOLD 100. Upper and lower case, and extra or missing spaces, are ignored. Keep the spelling correct." },
  { title: "* — Second listing, same account", body: "For example (S) Zade*. The same SKU listed twice in one account." },
  { title: "V — Variation listing", body: "For example (I) 16 MM HOLD 100V. Each listing is counted once." },
  { title: "V* — Second variation listing", body: "For example (I) 16 MM HOLD 100V*. A variation listed twice in the same account." },
  { title: "Pending", body: "A Master SKU with no listing in the selected account. Under All Accounts it means no account lists it at all." },
  { title: "SKU mismatch", body: "Case and spacing differences are not a mismatch. A warning appears only when the Master SKU or an allowed suffix cannot be found, or the spelling differs." },
];

export function SkuRules() {
  return (
    <div className="grid gap-x-8 gap-y-4 sm:grid-cols-2">
      {RULES.map((r) => (
        <div key={r.title}>
          <h4 className="text-[13px] font-semibold text-ink-900">{r.title}</h4>
          <p className="mt-1 text-[13px] leading-relaxed text-ink-600">{r.body}</p>
        </div>
      ))}
    </div>
  );
}
