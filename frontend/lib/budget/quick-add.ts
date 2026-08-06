import { parseAmountToCents } from "@/lib/format";

/**
 * Reading one typed line into an expense.
 *
 * The budget screen's only required gesture is a sentence and Enter: "Ăn tối
 * 450k" becomes a 450,000 expense called "Ăn tối", and "Tiền xe ra sân bay"
 * becomes a draft with no amount yet. Everything else — who paid, how it
 * splits, which category — is filled in afterwards, on the row.
 *
 * Deliberately **only a trailing amount**. "Ăn tối 4 người 450k" has two
 * numbers in it and no honest way to rank them, so the rule is the one a person
 * can hold in their head: the last thing on the line, if it is a number, is the
 * money. Anything else stays part of the description. The box prints what it
 * understood underneath itself, so a wrong guess is visible before it is saved
 * rather than after.
 *
 * Shared by the input's live preview and the server action that finally reads
 * it, so the number shown and the number stored cannot disagree.
 */

export type ParsedExpenseLine = {
  /** What is left after the amount is taken off the end. May be empty. */
  description: string;
  /** In hundredths, or null when the line named no amount. */
  amountCents: number | null;
};

/** The amount token: the last run of digits, separators and an optional unit. */
const TRAILING_AMOUNT = /\s([\d][\d.,]*)\s*(k|nghìn|nghin|tr|triệu|trieu|m)?$/i;

export function parseExpenseLine(input: string): ParsedExpenseLine {
  const line = input.trim().replace(/\s+/g, " ");
  if (line === "") return { description: "", amountCents: null };

  const match = line.match(TRAILING_AMOUNT);
  if (!match) return { description: line, amountCents: null };

  const amountCents = parseAmountToCents(`${match[1]}${match[2] ?? ""}`);
  // A number that will not parse, or a zero, is not an amount — leave it in the
  // description rather than quietly dropping what somebody typed.
  if (amountCents === null || amountCents <= 0) {
    return { description: line, amountCents: null };
  }

  return {
    description: line.slice(0, match.index).trim(),
    amountCents,
  };
}
