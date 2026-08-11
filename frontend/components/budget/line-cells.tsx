"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";

import { setExpenseAmount, setExpenseLine } from "@/app/actions/expenses";
import { Input } from "@/components/ui/input";
import { rateMatchesTotal } from "@/lib/budget/plan";
import { formatCents } from "@/lib/format";
import { idleState } from "@/lib/forms";
import { cn } from "@/lib/utils";

/**
 * The row's editable numbers: `AmountCell` for the total, `RateCells` for the
 * `216,000 × 10` behind it.
 *
 * **They were one strip for half a day and it read as a mostly-empty ruler.**
 * `rate × 1 = ₫2,000,000` stretched across the whole card for three short
 * numbers, and the `× 1` was on almost every row, because almost every cost is
 * one of a thing. Splitting them puts each where it belongs: the total at the
 * end of the description line, aligned with the band's own total; the working
 * on the quiet meta line, and only when there is any.
 *
 * **This is the spreadsheet the product is replacing, kept.** Every group trip
 * budget starts life as a sheet with a unit price column, a quantity column and
 * a total column, and the thing people miss when they leave it is being able to
 * click a number and change it. Before this, the row had neither: the rate was
 * a dim `× rate` link that had to be hovered to be found and expanded into two
 * 28px boxes, and **an amount that already existed was plain text** — the only
 * way to correct ₫1,000,000 was to open the dialog. The one number most likely
 * to be wrong was the one number you could not touch.
 *
 * Three rules hold this together:
 *
 * - **Fixed widths, right-aligned.** Every card in a band is the same width, so
 *   three right-aligned cells of fixed size line up down the column without any
 *   shared grid — and therefore without REG-19, where a header grid and a row
 *   grid computed different `auto` tracks and drifted 180px apart. Nothing here
 *   sizes to its content, so nothing can drift.
 * - **Borderless until you go near it.** A cell shows its outline on hover and
 *   its ring on focus, which is what makes a grid of numbers read as a document
 *   rather than as a form of forty inputs. The affordance is still there for the
 *   keyboard: Tab lands on each cell in turn.
 * - **No `<form>` anywhere.** Three sibling text fields with no submit button
 *   have no implicit submission at all per the HTML spec, so a form here would
 *   silently swallow Enter — and a form nested in another form is REG-20. Enter
 *   is handled by hand, and blur commits, which is what a spreadsheet does.
 *
 * The unit price and the quantity write through `setExpenseLine`; the total
 * writes through `setExpenseAmount`. Both re-split in the same breath, so a
 * corrected number moves the balances rather than leaving the ledger and the
 * settlement list disagreeing.
 */
function useCellWrite(tripId: string, expenseId: string) {
  const [pending, startTransition] = useTransition();

  function write(
    action: typeof setExpenseLine,
    fields: Record<string, string>,
    fieldNames: string[],
  ) {
    const formData = new FormData();
    formData.set("tripId", tripId);
    formData.set("expenseId", expenseId);
    for (const [key, value] of Object.entries(fields)) formData.set(key, value);

    startTransition(async () => {
      const result = await action(idleState, formData);
      if (result.ok) return;
      const named = fieldNames
        .map((name) => result.fieldErrors?.[name])
        .find(Boolean);
      toast.error(named ?? result.error ?? "");
    });
  }

  return { pending, write };
}

/**
 * The total, at the right-hand end of the card's first line.
 *
 * Split from the rate cells because the two answer different questions and want
 * different places. The total is *the* number on the card — it lines up with
 * the band's own total above it and with every other row's — while a unit price
 * is working, and working belongs on the quiet line underneath.
 */
export function AmountCell({
  tripId,
  expenseId,
  description,
  amountCents,
  currency,
  disabled,
}: {
  tripId: string;
  expenseId: string;
  description: string;
  amountCents: number | null;
  currency: string;
  disabled?: boolean;
}) {
  const { pending, write } = useCellWrite(tripId, expenseId);

  return (
    <NumberCell
      plain={amountCents === null ? "" : String(amountCents / 100)}
      display={amountCents === null ? "" : formatCents(amountCents, currency)}
      placeholder="How much?"
      label={`Amount for ${description}`}
      testId="expense-amount"
      width="w-36"
      disabled={disabled || pending}
      emphasis
      onCommit={(next) => write(setExpenseAmount, { amount: next }, ["amount"])}
    />
  );
}

/**
 * `500,000 × 4` — the working behind the total, on the meta line.
 *
 * **There is no `= total` here and no `× 1`.** The equals sign spanned the whole
 * card for a three-character sum and the quantity read "1" on almost every row,
 * because almost every cost is one of a thing. `formatLineRate` had this right
 * before the cells replaced it: a column of "× 1" stands between the reader and
 * the handful of rows where the multiplier is the interesting part.
 */
export function RateCells({
  tripId,
  expenseId,
  description,
  unitCents,
  quantity,
  amountCents,
  currency,
  disabled,
  className,
}: {
  tripId: string;
  expenseId: string;
  description: string;
  unitCents: number | null;
  quantity: number;
  /** Only to tell whether the rate still multiplies out to it. */
  amountCents: number | null;
  currency: string;
  disabled?: boolean;
  className?: string;
}) {
  const { pending, write } = useCellWrite(tripId, expenseId);

  /** The rate no longer multiplies out to the total somebody typed over it. */
  const stale = !rateMatchesTotal(unitCents, quantity, amountCents);

  return (
    <span className={cn("flex items-center gap-0.5", className)}>
      <NumberCell
        // Both cells post both values: `setExpenseLine` reads an empty unit as
        // "clear the rate", so editing the quantity alone would wipe the price
        // if the price were not sent alongside it.
        plain={unitCents === null ? "" : String(unitCents / 100)}
        display={unitCents === null ? "" : formatCents(unitCents, currency)}
        placeholder="rate"
        label={`Unit price for ${description}`}
        testId="rate-unit"
        width="w-24"
        disabled={disabled || pending}
        stale={stale}
        onCommit={(next) =>
          write(setExpenseLine, { unit: next, quantity: String(quantity) }, [
            "unit",
            "quantity",
          ])
        }
      />

      <Operator>×</Operator>

      <NumberCell
        plain={String(quantity)}
        display={String(quantity)}
        placeholder="1"
        label={`Quantity for ${description}`}
        testId="rate-quantity"
        width="w-10"
        inputMode="numeric"
        disabled={disabled || pending}
        stale={stale}
        onCommit={(next) =>
          write(
            setExpenseLine,
            {
              unit: unitCents === null ? "" : String(unitCents / 100),
              quantity: next,
            },
            ["unit", "quantity"],
          )
        }
      />
    </span>
  );
}

/**
 * One cell: formatted at rest, plain while you are in it.
 *
 * The swap is the point. `₫2,160,000` is what you want to read and the worst
 * possible thing to edit — every keystroke would have to survive a currency
 * symbol and three group separators — so focusing a cell replaces it with the
 * bare number and leaving puts the formatting back. That is exactly what a
 * spreadsheet does with its formula bar, minus the bar.
 *
 * `draft === null` means "not being edited", which is a different state from
 * "being edited and empty" — an empty draft is how a rate gets cleared, so the
 * two cannot share a value.
 */
function NumberCell({
  plain,
  display,
  placeholder,
  label,
  testId,
  width,
  inputMode = "decimal",
  disabled,
  emphasis,
  stale,
  onCommit,
}: {
  /** The value as a bare number, for editing. */
  plain: string;
  /** The value as it should be read, for resting. */
  display: string;
  placeholder: string;
  label: string;
  testId: string;
  width: string;
  inputMode?: "decimal" | "numeric";
  disabled?: boolean;
  /** The total. Heavier, because it is what the eye lands on down a column. */
  emphasis?: boolean;
  /** Part of a rate that no longer multiplies out to the total beside it. */
  stale?: boolean;
  onCommit: (value: string) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);

  function commit() {
    const next = draft;
    setDraft(null);
    // Nothing typed, or typed back to what was already there: no write. This is
    // what keeps tabbing across a row from firing three round trips and three
    // revalidations for a person who was only looking.
    if (next === null || next.trim() === plain.trim()) return;
    onCommit(next);
  }

  return (
    <Input
      value={draft ?? display}
      placeholder={placeholder}
      inputMode={inputMode}
      disabled={disabled}
      aria-label={label}
      data-testid={testId}
      onFocus={() => setDraft(plain)}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={commit}
      onKeyDown={(event) => {
        if (event.key === "Enter") {
          event.preventDefault();
          // Blur rather than commit directly: `onBlur` then finds `draft`
          // already null and does nothing, so one keypress is one write.
          commit();
          event.currentTarget.blur();
          return;
        }
        if (event.key === "Escape") {
          setDraft(null);
          event.currentTarget.blur();
        }
      }}
      title={
        stale ? "This rate no longer multiplies out to the total." : undefined
      }
      className={cn(
        "tabular h-6 rounded px-1 text-right text-[0.8125rem]",
        // A document, not a form: no border until the pointer or the keyboard
        // says otherwise. `border-transparent` rather than `border-0` so the
        // cell does not change width when its outline appears.
        "border-transparent bg-transparent hover:border-input",
        "disabled:cursor-default disabled:opacity-70 disabled:hover:border-transparent",
        width,
        emphasis && "h-8 px-1.5 text-[1.125rem] font-semibold text-foreground",
        // Said in a colour *and* in the title above, because a colour on its own
        // is the one warning nobody is obliged to notice.
        stale && "text-status-maybe",
      )}
    />
  );
}

/** The × between the two rate cells. Punctuation, so it is hidden. */
function Operator({ children }: { children: React.ReactNode }) {
  return (
    <span aria-hidden className="text-[0.8125rem] text-muted-foreground">
      {children}
    </span>
  );
}
