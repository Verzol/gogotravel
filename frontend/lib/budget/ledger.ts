/**
 * Whether an expense has enough of itself to be split.
 *
 * The one place this question is answered, because three things depend on the
 * answer and they must not drift: which expenses carry shares (enforced in
 * Postgres by `expense_shares_add_up`), which ones move a balance
 * (lib/data/expenses.ts), and which ones the screen draws as unfinished
 * (components/budget/).
 *
 * Deliberately **not** the same as "counts toward the total". A draft is money
 * that was really spent, so it belongs in the total and in the per-head average
 * from the moment it has a number. What it cannot do is move a balance: a share
 * says who *owed*, and with nobody on the paying side there is no other half to
 * it — the trip's balances would stop summing to zero and calculateSettlements
 * would refuse the whole list.
 *
 * Lives here rather than beside the reads because the expense rows ask it too,
 * and lib/data/expenses.ts imports the Supabase server client — importing it
 * from a client component would drag that into the browser bundle.
 */
export function inLedger(expense: {
  amount_cents: number | null;
  payer_id: string | null;
  paid_from: string;
}): boolean {
  if (expense.amount_cents === null) return false;
  return expense.paid_from === "fund" || expense.payer_id !== null;
}
