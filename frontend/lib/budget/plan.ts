/**
 * Unit price × quantity — how a total was arrived at.
 *
 * Every group that plans a trip properly does it in a spreadsheet first, and
 * that spreadsheet always has the same two columns before the total: what one
 * of the thing costs, and how many. "216,000 × 10 nights = 2,160,000." Storing
 * only the 2,160,000 meant the arithmetic had to live somewhere else — a chat
 * message, somebody's head — and the app held a number nobody could check.
 *
 * **This is provenance, not money.** `amount_cents` stays the only total that
 * anything derives from: `inLedger`, `sharesFor` and the `expense_shares_add_up`
 * trigger all still key on it and the paying side, exactly as they do for
 * `estimated_cents`. What is here decides how a row *reads*, never what it is
 * worth. The two must be allowed to disagree — a price quoted in March is not
 * wrong in August because the bill came to something else — which is why the
 * migration deliberately carries no CHECK tying them together.
 *
 * **`quantity` is not the number of people sharing.** Five rented motorbikes
 * between ten people is quantity 5 and a ten-way split. They are different
 * questions with different answers, and the one time they coincide (ten bus
 * seats for ten people) is a coincidence, not a rule.
 */

/** The most units one row may claim. Beyond this it is a typo, not a plan. */
export const MAX_QUANTITY = 9_999;

/**
 * What the line comes to.
 *
 * Integer hundredths throughout, like everything else that touches money — the
 * multiplication is exact, and nothing here ever divides. `Math.round` is
 * belt-and-braces against a non-integer sneaking in from a hand-edited row.
 */
export function lineTotal(unitCents: number, quantity: number): number {
  return Math.round(unitCents * quantity);
}

/**
 * Read a typed quantity, or null if it is not a whole count.
 *
 * Deliberately stricter than `parseAmountToCents`: "10" is the only thing
 * anybody means by ten, and accepting "10.5 nights" would put a fractional
 * count in a column the database refuses anyway. Rejecting it here turns a
 * constraint violation into a sentence.
 */
export function parseQuantity(input: string): number | null {
  const text = input.trim();
  if (text === "") return null;
  if (!/^\d+$/.test(text)) return null;

  const value = Number.parseInt(text, 10);
  if (!Number.isFinite(value) || value < 1 || value > MAX_QUANTITY) return null;
  return value;
}

/**
 * Whether a row still describes itself honestly.
 *
 * A unit price and a quantity that no longer multiply out to the total is not
 * an error — see the note at the top — but it is worth *saying*, because the
 * reader is entitled to know the two numbers beside each other are not the two
 * numbers behind the third. The row prints a quiet marker rather than
 * correcting anything.
 */
export function rateMatchesTotal(
  unitCents: number | null,
  quantity: number,
  totalCents: number | null,
): boolean {
  // Anything not a finite number means there is no rate to disagree with the
  // total, so nothing to warn about. Without this, `NaN === total` is false and
  // every row on a pre-migration database was flagged as stale.
  if (!Number.isFinite(unitCents) || !Number.isFinite(quantity)) return true;
  if (unitCents === null || totalCents === null) return true;
  return lineTotal(unitCents, quantity) === totalCents;
}
