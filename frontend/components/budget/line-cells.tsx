"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";

import { setExpenseLine } from "@/app/actions/expenses";
import { Input } from "@/components/ui/input";
import { rateMatchesTotal } from "@/lib/budget/plan";
import { formatCents } from "@/lib/format";
import { idleState } from "@/lib/forms";
import { cn } from "@/lib/utils";

/**
 * The row's numbers: `RateCells` for the `216,000 × 10` you type, `AmountCell`
 * for the total it comes to.
 *
 * **This is the spreadsheet the product is replacing, kept.** Every group trip
 * budget starts life as a sheet with a unit price column, a quantity column and
 * a total column, and the thing people miss when they leave it is being able to
 * click a number and change it. The rate used to be a dim `× rate` link that
 * had to be hovered to be found and expanded into two 28px boxes; the cells are
 * always on and always in place instead.
 *
 * **Two inputs and one result, not three inputs (2026-08-11).** The total was
 * editable too, and that gave one line two ways to say the same thing with no
 * rule about which wins: typing 90 over a `30 × 3` left a rate that no longer
 * multiplied out, and the product then had to invent an amber warning to
 * explain its own inconsistency. Now the price and the count are the inputs and
 * the total is what they come to. A cost that is one of a thing has quantity 1,
 * so the price cell *is* the total field there — which is why this loses no
 * capability.
 *
 * Three rules hold this together:
 *
 * - **Fixed widths, right-aligned.** Every card in a band is the same width, so
 *   right-aligned cells of fixed size line up down the column without any
 *   shared grid — and therefore without REG-19, where a header grid and a row
 *   grid computed different `auto` tracks and drifted 180px apart. Nothing here
 *   sizes to its content, so nothing can drift. The widths are measured against
 *   a *dong* amount: `w-24` cut `1,300,000.00` to `1,300,00`, and a money cell
 *   truncated mid-digit reads as a different number.
 * - **A cell looks like a cell.** These were borderless until hover, so a grid
 *   of numbers would read as a document rather than as forty inputs. It read as
 *   neither: on a card with no visible field anywhere, three numbers that
 *   happened to accept typing were three numbers nobody knew they could type
 *   into. A faint resting fill buys the affordance, and the read-only total
 *   keeps a transparent rest so the difference between the two is visible
 *   before you touch anything.
 * - **No `<form>` anywhere.** Two sibling text fields with no submit button
 *   have no implicit submission at all per the HTML spec, so a form here would
 *   silently swallow Enter — and a form nested in another form is REG-20. Enter
 *   is handled by hand, and blur commits, which is what a spreadsheet does.
 *
 * Both cells write through `setExpenseLine`, which re-splits in the same
 * breath, so a corrected number moves the balances rather than leaving the
 * ledger and the settlement list disagreeing.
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
 * The total, at the right-hand end of the line. **Read-only since 2026-08-11.**
 *
 * It was an editable cell, on the argument that the number most likely to be
 * wrong should not be the only one you cannot touch. That argument was right
 * about the problem and wrong about where to fix it: with a price, a quantity
 * *and* a total all editable, the line had two ways to say the same thing and
 * no rule about which wins. Typing 90 into a total under `30 × 3` left a rate
 * that no longer multiplied out, which the cells then had to flag in amber —
 * a warning the product invented and then had to explain.
 *
 * So the total is what the line *comes to*, and the way to change it is the
 * price. A cost that is simply one of a thing has quantity 1, where the price
 * cell and the total are the same number and typing into the price is typing
 * the total — which is what makes this a simplification rather than a lost
 * capability. The dialog still takes an amount directly, and quick-add still
 * reads one off the end of a typed line.
 *
 * An `<output>` rather than a `<span>`: it is the result of a calculation shown
 * beside the fields that produce it, which is the element's whole definition,
 * and it carries an accessible name so a screen reader reads "Total for
 * Homestay" instead of a bare number.
 */
export function AmountCell({
  description,
  amountCents,
  currency,
}: {
  description: string;
  amountCents: number | null;
  currency: string;
}) {
  return (
    <output
      data-testid="expense-amount"
      aria-label={`Total for ${description}`}
      // Same box as a cell so the column still lines up, minus every
      // affordance: no resting fill, no hover border, not focusable.
      className={cn(
        // Narrower below `sm`: the whole line is 480px of fixed cells and
        // controls, which is wider than a phone, and a money column that runs
        // off the side of the screen is worse than one that shows fewer digits.
        "tabular flex h-8 w-28 items-center justify-end px-1.5 text-[1.0625rem] font-semibold sm:w-36",
        amountCents === null ? "text-muted-foreground/60" : "text-foreground",
      )}
    >
      {/* An em dash, not a blank. A row with no price yet has no total, and an
          empty box at the end of the line reads as a field waiting to be
          filled — which is exactly the invitation this cell no longer makes. */}
      {amountCents === null ? "—" : formatCents(amountCents, currency)}
    </output>
  );
}

/**
 * `500,000 × 4` — the price and the count, on the line itself.
 *
 * **Always on, blank or not (2026-08-11).** These used to hide behind a hover
 * until a price existed, on the argument that `× 1` is noise on almost every
 * row. True of a *rendered* `× 1`, and false of an empty cell: a group trip
 * budget is a sheet with a unit-price column and a quantity column, those two
 * numbers are half of why anybody opens it, and a cell nobody can see is a cell
 * nobody fills in. The placeholder is the invitation; the row's `=` and total
 * complete the sum to the right of them.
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
        placeholder="price"
        label={`Unit price for ${description}`}
        testId="rate-unit"
        // Wide enough for a unit price in dong. `w-24` truncated
        // "1,300,000.00" to "1,300,00" — a number cut off mid-digit reads as a
        // different number, which is the one failure a money cell cannot have.
        width="w-24 sm:w-32"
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
        "tabular h-7 rounded px-1.5 text-right text-sm text-foreground",
        // **A cell that looks like a cell (2026-08-11).** These were borderless
        // until hover, on the argument that a grid of numbers should read as a
        // document rather than as forty inputs. It read as neither: on a card
        // with no visible field anywhere, three numbers that happened to accept
        // typing were three numbers nobody knew they could type into, and
        // entering an amount was the loudest complaint about this screen. A
        // faint resting fill costs the document look and buys the affordance,
        // which is the trade a spreadsheet makes too.
        "border-transparent bg-muted/50 hover:bg-muted hover:border-input",
        "placeholder:text-muted-foreground/70",
        "disabled:cursor-default disabled:bg-transparent disabled:opacity-70 disabled:hover:border-transparent",
        width,
        emphasis &&
          "h-8 text-[1.0625rem] font-semibold text-foreground bg-transparent hover:bg-muted",
        // Said in a colour *and* in the title above, because a colour on its own
        // is the one warning nobody is obliged to notice.
        stale && "text-status-maybe",
      )}
    />
  );
}

/**
 * The `×` between the two rate cells, and the `=` before the total.
 *
 * Punctuation, so it is hidden from a screen reader — the cells' own labels
 * ("Unit price for Homestay", "Quantity for Homestay") already say what each
 * number is, and "times" read aloud between them adds nothing.
 */
export function Operator({ children }: { children: React.ReactNode }) {
  return (
    <span aria-hidden className="shrink-0 text-sm text-muted-foreground">
      {children}
    </span>
  );
}
