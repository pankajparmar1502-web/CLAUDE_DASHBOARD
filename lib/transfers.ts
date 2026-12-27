/**
 * Money moving between the firms.
 *
 * When one firm is short, another pays on its behalf. Nothing is spent at
 * that moment — the spend happens later, when the money leaves for a supplier,
 * and that is the expense. The movement between the firms is a debt, and this
 * is where it is kept.
 *
 * Counting a transfer as a cost would double the same rupee: once when
 * Baghban hands it over, and again when Evergreen pays the supplier with it.
 */
export type Transfer = {
  id: string; transfer_date: string; from_firm: string; to_firm: string;
  amount: number; note: string; payment_mode: string; status: string;
  entered_by: string | null;
};

export type Balance = { a: string; b: string; net: number };

/**
 * What each pair still owes, netted.
 *
 * A pair is held in one direction only — the one money is owed in — so two
 * firms lending to each other turn into a single line rather than two that
 * have to be subtracted by eye. `net` is always positive, and `a` is the firm
 * that is out of pocket.
 */
export function balances(transfers: Transfer[]): Balance[] {
  const pairs = new Map<string, number>();

  for (const t of transfers) {
    if (t.status !== "Approved") continue;
    // One key for a pair, whichever way the money went: the firms sorted, and
    // the amount signed by which of them paid.
    const [first, second] = [t.from_firm, t.to_firm].sort();
    const key = `${first}|${second}`;
    const signed = t.from_firm === first ? Number(t.amount) : -Number(t.amount);
    pairs.set(key, (pairs.get(key) ?? 0) + signed);
  }

  return [...pairs.entries()]
    .filter(([, net]) => Math.abs(net) >= 0.5)
    .map(([key, net]) => {
      const [first, second] = key.split("|");
      return net > 0
        ? { a: first, b: second, net }
        : { a: second, b: first, net: -net };
    })
    .sort((x, y) => y.net - x.net);
}

/** What one firm is owed, less what it owes, across every pair. */
export function firmPosition(transfers: Transfer[], firm: string): number {
  return balances(transfers).reduce((total, b) =>
    total + (b.a === firm ? b.net : b.b === firm ? -b.net : 0), 0);
}
