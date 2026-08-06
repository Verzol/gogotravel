/**
 * Splitting a bill, and turning what everyone owes into the fewest transfers.
 *
 * See docs/03-Architecture.md §6.3. Three invariants run through the whole
 * file, and each one is asserted rather than assumed:
 *
 *   1. the shares of an expense sum to its amount,
 *   2. balances across a trip sum to zero,
 *   3. settling n people takes at most n − 1 transfers.
 *
 * **Everything here is integer hundredths of the currency unit.** Not floats:
 * `amount / n` in floating point is exactly how a split stops summing to the
 * amount, and the error shows up as money that belongs to nobody. Formatting
 * back to a readable string is `formatCurrency` in lib/format.ts, which is the
 * only place a division by 100 belongs.
 */

/**
 * The common fund, standing in the balance map where a user id would.
 *
 * Everything about the fund is already expressible in the two shapes below, so
 * none of the arithmetic here knows it exists:
 *
 *   - paying into the fund is a Payment by you and a Share owed by the fund,
 *   - the fund buying dinner is a Payment by the fund, split as Shares as usual.
 *
 * Balances still sum to zero, and the end-of-trip refund needs no rule of its
 * own: money left in the pot makes the fund a debtor, and calculateSettlements
 * emits "the fund pays you back" without being told about refunds.
 *
 * Not a UUID on purpose. Every real participant id is one, so this can never
 * collide with a person, and a fund entry that leaked into a user-shaped query
 * would fail loudly rather than match somebody.
 */
export const FUND_ID = "fund";

/** One person's part of one expense — or the fund's, when it is FUND_ID. */
export type Share = { userId: string; amountCents: number };

/** One payment, as balances need to see it. */
export type Payment = { payerId: string; amountCents: number };

/** "from pays to, amountCents." */
export type Settlement = { from: string; to: string; amountCents: number };

/**
 * Split an amount evenly, giving the leftover pennies to the earliest joiners.
 *
 * 100.00 between three people is 33.34 / 33.33 / 33.33 rather than three times
 * 33.33, which would lose a cent. Somebody has to carry the remainder, and
 * doing it by an order the caller controls makes it repeatable — the same
 * split recomputed twice produces the same rows, so an edit does not shuffle
 * who is up a penny. `participantIds` therefore has to arrive in join order,
 * oldest first; every caller reads the roster, which is already sorted that
 * way (see getTripContext).
 */
export function splitEqual(
  amountCents: number,
  participantIds: string[],
): Share[] {
  if (participantIds.length === 0) return [];

  const base = Math.floor(amountCents / participantIds.length);
  let remainder = amountCents - base * participantIds.length;

  return participantIds.map((userId) => {
    const extra = remainder > 0 ? 1 : 0;
    remainder -= extra;
    return { userId, amountCents: base + extra };
  });
}

/** True when a set of shares is a legal split of `amountCents`. */
export function sharesAddUp(amountCents: number, shares: Share[]): boolean {
  return sumOf(shares.map((s) => s.amountCents)) === amountCents;
}

/**
 * balance = what you paid − what you owed.
 *
 * Positive means the trip owes you. The result deliberately includes everyone
 * who appears on either side, including people whose balance is zero: "settled
 * up" is a fact worth showing, and dropping them would make a member disappear
 * from the budget screen the moment they came out even.
 */
export function calculateBalances(
  payments: Payment[],
  shares: Share[],
): Record<string, number> {
  const balances: Record<string, number> = {};

  for (const { payerId, amountCents } of payments) {
    balances[payerId] = (balances[payerId] ?? 0) + amountCents;
  }
  for (const { userId, amountCents } of shares) {
    balances[userId] = (balances[userId] ?? 0) - amountCents;
  }

  return balances;
}

/**
 * The fewest transfers that clear a set of balances.
 *
 * Greedy: repeatedly settle the largest creditor against the largest debtor.
 * Each pass zeroes at least one of the two, so n people take at most n − 1
 * transfers — which is the invariant asserted at the end.
 *
 * This is not the provably minimal answer in every case; finding that is
 * NP-hard, and it would trade a guarantee nobody asked for against an answer
 * that is hard to explain. Greedy is what §6.3 specifies.
 */
export function calculateSettlements(
  balances: Record<string, number>,
): Settlement[] {
  const total = sumOf(Object.values(balances));
  if (total !== 0) {
    // Not a rounding artefact — integers cannot drift. A non-zero total means
    // an expense whose shares do not add up reached the database, so the
    // numbers below would be fiction.
    throw new Error(`Balances must sum to zero, got ${total}`);
  }

  const creditors = entriesWhere(balances, (v) => v > 0);
  const debtors = entriesWhere(balances, (v) => v < 0).map(
    ([id, v]) => [id, -v] as [string, number],
  );

  const settlements: Settlement[] = [];
  let c = 0;
  let d = 0;

  while (c < creditors.length && d < debtors.length) {
    const [creditorId, credit] = creditors[c];
    const [debtorId, debt] = debtors[d];
    const amountCents = Math.min(credit, debt);

    settlements.push({ from: debtorId, to: creditorId, amountCents });

    creditors[c] = [creditorId, credit - amountCents];
    debtors[d] = [debtorId, debt - amountCents];
    if (creditors[c][1] === 0) c += 1;
    if (debtors[d][1] === 0) d += 1;
  }

  // Participants, not people: the fund counts as one of them, which is what
  // keeps the bound honest once it is in the map.
  const participants = Object.keys(balances).length;
  if (participants > 0 && settlements.length > participants - 1) {
    throw new Error(
      `Settling ${participants} participants took ${settlements.length} transfers`,
    );
  }

  return settlements;
}

function sumOf(values: number[]): number {
  return values.reduce((total, value) => total + value, 0);
}

/** Largest first, so the greedy pass above clears the biggest debts early. */
function entriesWhere(
  balances: Record<string, number>,
  keep: (value: number) => boolean,
): [string, number][] {
  return Object.entries(balances)
    .filter(([, value]) => keep(value))
    .sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]));
}
