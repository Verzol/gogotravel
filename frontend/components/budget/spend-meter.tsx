"use client";

import { useState, useTransition } from "react";
import { Pencil } from "lucide-react";
import { toast } from "sonner";

import { setTripBudget } from "@/app/actions/trips";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { SubmitButton } from "@/components/shared/submit-button";
import { formatCents, pluralize } from "@/lib/format";
import { idleState } from "@/lib/forms";
import { cn } from "@/lib/utils";

/**
 * What this trip has come to, against what the group meant to spend.
 *
 * It replaces the old "per head" stat, which was an average of everything
 * logged over everyone attending and therefore nobody's actual share: it
 * counted drafts, and it ignored who was really in each split, so on any subset
 * or custom split it was a wrong number printed in large type.
 *
 * **The big number is the committed total, not what has been paid.** "Are we
 * going to overrun" is a forward-looking question, and a priced draft is money
 * this trip has already decided to spend — leaving it out until somebody
 * fronts it would let a budget look healthy right up to the moment three
 * bookings land. The line underneath splits the same figure into what has
 * actually left a pocket and what has not, which is what retires the paragraph
 * that used to sit under the total explaining why it disagreed with the
 * balances. Two labelled numbers explain themselves; one number and a footnote
 * does not.
 *
 * A trip with no budget is the normal starting state, not a gap to nag about:
 * the total stands on its own and the organizer gets a quiet way in.
 */
export function SpendMeter({
  tripId,
  totalCents,
  spentCents,
  budgetCents,
  draftCount,
  currency,
  canEdit,
}: {
  tripId: string;
  /** Everything logged, priced drafts included. */
  totalCents: number;
  /** The part of it that is in the ledger — money somebody actually paid. */
  spentCents: number;
  budgetCents: number | null;
  draftCount: number;
  currency: string;
  canEdit: boolean;
}) {
  const [editing, setEditing] = useState(false);

  const plannedCents = totalCents - spentCents;
  const overBudget = budgetCents !== null && totalCents > budgetCents;
  // Capped for the bar's width only. The number beside it still tells the
  // truth, and a bar that ran past its track would just be a rendering bug.
  const filled =
    budgetCents && budgetCents > 0
      ? Math.min(100, Math.round((totalCents / budgetCents) * 100))
      : 0;

  return (
    <section
      data-testid="spend-meter"
      className="grid gap-2 rounded-xl border border-border bg-card p-4"
    >
      <div className="flex items-center justify-between gap-2">
        <h2 className="font-mono text-[0.6875rem] font-medium uppercase tracking-[0.14em] text-muted-foreground">
          The trip so far
        </h2>
        {canEdit && !editing && (
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            onClick={() => setEditing(true)}
            aria-label={budgetCents === null ? "Set a budget" : "Change the budget"}
            className="text-muted-foreground"
          >
            <Pencil className="size-3.5" aria-hidden />
          </Button>
        )}
      </div>

      <p className="flex flex-wrap items-baseline gap-x-1.5">
        <span
          data-testid="budget-total"
          className={cn(
            "tabular font-display text-2xl font-semibold",
            overBudget && "text-destructive",
          )}
        >
          {formatCents(totalCents, currency)}
        </span>
        {budgetCents !== null && (
          <span className="tabular text-sm text-muted-foreground">
            of {formatCents(budgetCents, currency)}
          </span>
        )}
      </p>

      {budgetCents !== null && (
        <>
          <div
            className="h-1.5 overflow-hidden rounded-full bg-muted"
            role="progressbar"
            aria-valuenow={filled}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-label="Budget used"
          >
            <div
              className={cn(
                "h-full rounded-full transition-[width]",
                overBudget ? "bg-destructive" : "bg-primary",
              )}
              style={{ width: `${Math.max(filled, totalCents > 0 ? 2 : 0)}%` }}
            />
          </div>
          <p className="tabular text-xs text-muted-foreground">
            {overBudget
              ? `${formatCents(totalCents - budgetCents, currency)} over`
              : `${formatCents(budgetCents - totalCents, currency)} left`}
          </p>
        </>
      )}

      <p className="tabular text-xs text-muted-foreground">
        <span data-testid="budget-spent" className="font-medium text-foreground">
          {formatCents(spentCents, currency)}
        </span>{" "}
        paid
        {plannedCents > 0 && (
          <>
            {" · "}
            <span className="font-medium text-foreground">
              {formatCents(plannedCents, currency)}
            </span>{" "}
            still to settle
          </>
        )}
      </p>

      {draftCount > 0 && (
        <p className="text-xs text-muted-foreground" data-testid="draft-nudge">
          {/* Counted in the total above and deliberately not in the balances: a
              share with nobody on the paying side would push the trip off zero.
              Saying so is what keeps the two numbers from looking like a bug. */}
          {pluralize(draftCount, "expense")} still missing an amount or who paid
          — counted in the total, not yet in anyone&rsquo;s balance.
        </p>
      )}

      {editing && (
        <BudgetField
          tripId={tripId}
          budgetCents={budgetCents}
          currency={currency}
          onDone={() => setEditing(false)}
        />
      )}
    </section>
  );
}

/**
 * The budget, as a field.
 *
 * Submitted by hand rather than through `<form action={…}>`, for the reason
 * recorded on components/budget/expense-dialog.tsx: React resets a form once
 * its action returns, refused or not, so a rejected amount would empty the box
 * while the person is still reading why.
 */
function BudgetField({
  tripId,
  budgetCents,
  currency,
  onDone,
}: {
  tripId: string;
  budgetCents: number | null;
  currency: string;
  onDone: () => void;
}) {
  const [value, setValue] = useState(
    budgetCents === null ? "" : String(budgetCents / 100),
  );
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;

    const formData = new FormData();
    formData.set("tripId", tripId);
    formData.set("budget", value);

    startTransition(async () => {
      const result = await setTripBudget(idleState, formData);
      if (result.ok) {
        setError(null);
        onDone();
        if (result.message) toast.success(result.message);
        return;
      }
      setError(result.fieldErrors?.budget ?? result.error ?? null);
    });
  }

  return (
    <form onSubmit={submit} className="grid gap-1.5 border-t border-border pt-3">
      <div className="flex items-end gap-2">
        <div className="grid flex-1 gap-1">
          <label
            htmlFor="tripBudget"
            className="text-xs font-medium text-muted-foreground"
          >
            Budget for the trip ({currency})
          </label>
          <Input
            autoFocus
            id="tripBudget"
            value={value}
            disabled={pending}
            onChange={(event) => setValue(event.target.value)}
            aria-invalid={error ? true : undefined}
            placeholder="6tr"
            className="h-9"
          />
        </div>
        <SubmitButton pending={pending} className="h-9">
          Save
        </SubmitButton>
      </div>

      {error ? (
        <p role="alert" className="text-xs text-destructive">
          {error}
        </p>
      ) : (
        <p className="text-xs text-muted-foreground">
          Leave it empty to go back to having no budget.
        </p>
      )}
    </form>
  );
}
