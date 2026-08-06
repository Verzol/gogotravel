import type { ExpenseWithShares, MemberBalance } from "@/lib/data/types";
import { inLedger } from "@/lib/budget/ledger";
import { FUND_ID, type Settlement } from "@/lib/settlement";
import { formatCents, formatShortDate } from "@/lib/format";

/**
 * The budget, as text that survives leaving the app.
 *
 * Both builders are pure and live here rather than in a component, so the
 * string a person copies and the file they download come from the same place
 * as what the screen renders — an export that quietly disagreed with the page
 * would be worse than no export.
 *
 * Locales are the pinned ones in lib/format.ts, as everywhere. `undefined`
 * would mean "whatever this machine has", and this text is generated on the
 * server and read on somebody else's phone (REG-12).
 */

/**
 * The settlement list as a message to paste into a group chat.
 *
 * Names, not ids, and the amounts formatted the way the screen formats them.
 * The trailing line about the fund is only there when the fund is in it: the
 * one transfer people query at the end of a trip is "why does the fund owe me",
 * and answering it in the message is cheaper than answering it in the chat.
 */
export function settlementSummary({
  tripName,
  settlements,
  nameById,
  currency,
}: {
  tripName: string;
  settlements: Settlement[];
  nameById: Map<string, string>;
  currency: string;
}): string {
  const lines = [`${tripName} — settling up`];

  if (settlements.length === 0) {
    lines.push("Everyone is square. Nothing to transfer.");
    return lines.join("\n");
  }

  for (const transfer of settlements) {
    const from = nameById.get(transfer.from) ?? "Someone";
    const to = nameById.get(transfer.to) ?? "Someone";
    lines.push(`${from} → ${to}: ${formatCents(transfer.amountCents, currency)}`);
  }

  if (settlements.some((t) => t.from === FUND_ID || t.to === FUND_ID)) {
    lines.push("");
    lines.push("“The fund” is the common pot — money left in it comes back out.");
  }

  return lines.join("\n");
}

/** One CSV field, quoted the way every spreadsheet expects. */
function cell(value: string | number | null | undefined): string {
  const text = value === null || value === undefined ? "" : String(value);
  // Always quoted rather than only when needed. A description with a comma in
  // it is the common case here, and conditional quoting is the rule that gets
  // one branch wrong.
  return `"${text.replace(/"/g, '""')}"`;
}

/**
 * The ledger as a spreadsheet.
 *
 * Columns match the row on screen plus the two things the screen implies and
 * never prints: how many people the cost was split between, and what the
 * reader's own share of it was. Drafts are included and flagged rather than
 * filtered out — they are in the trip total, so a file that dropped them would
 * not add up to the number the person exporting it just looked at.
 *
 * A UTF-8 BOM leads the file because Excel on Windows reads a plain UTF-8 CSV
 * as the local codepage, and Vietnamese names come out as mojibake. Every other
 * reader ignores it.
 */
export function ledgerCsv({
  expenses,
  balances,
  currency,
}: {
  expenses: ExpenseWithShares[];
  balances: MemberBalance[];
  currency: string;
}): string {
  const nameById = new Map(balances.map((b) => [b.userId, b.user?.display_name ?? ""]));

  const rows = [
    [
      "Date",
      "Description",
      "Category",
      "Amount",
      "Currency",
      "Paid by",
      "Split between",
      "In the ledger",
    ].map(cell),
  ];

  for (const expense of expenses) {
    rows.push(
      [
        expense.spent_on ? formatShortDate(expense.spent_on) : "",
        expense.description,
        expense.category ?? "",
        expense.amount_cents === null
          ? ""
          : (expense.amount_cents / 100).toFixed(2),
        currency,
        expense.paid_from === "fund"
          ? "The fund"
          : (nameById.get(expense.payer_id ?? "") ?? ""),
        expense.shares.length,
        inLedger(expense) ? "yes" : "draft",
      ].map(cell),
    );
  }

  rows.push([]);
  rows.push(["Who", "Paid", "Owed", "Settled", "Net"].map(cell));
  for (const balance of balances) {
    rows.push(
      [
        balance.user?.display_name ?? "",
        (balance.paid / 100).toFixed(2),
        (balance.owed / 100).toFixed(2),
        (balance.settled / 100).toFixed(2),
        (balance.net / 100).toFixed(2),
      ].map(cell),
    );
  }

  return `﻿${rows.map((row) => row.join(",")).join("\r\n")}\r\n`;
}
