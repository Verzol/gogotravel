"use client";

import { useState, useTransition } from "react";
import { Pencil, Wallet } from "lucide-react";
import { toast } from "sonner";

import { setTripBudget } from "@/app/actions/trips";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { CategorySplit } from "@/components/budget/category-split";
import { PANEL, PANEL_HERO, PanelHead } from "@/components/budget/panel-head";
import { SubmitButton } from "@/components/shared/submit-button";
import { METER_FILL, METER_TEXT, meterPercent, meterTone } from "@/lib/budget/meter";
import type { CategorySpend } from "@/lib/data/expenses";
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
 * **The big number is what has actually been paid.** It used to be the
 * committed total, drafts included, and that was defensible — "are we going to
 * overrun" is a forward-looking question, and a priced draft is money this trip
 * has already decided to spend. But it is not the number anybody arrives
 * expecting a budget screen to lead with, and every other product in this space
 * leads with real spend, so the headline was quietly answering a different
 * question from the one being asked and looking wrong for it.
 *
 * The forward-looking figure has not gone anywhere: it is the line underneath,
 * it is still what the bar and the over/under measure against the budget, and
 * it is still labelled. Two labelled numbers explain themselves; one number and
 * a footnote does not.
 *
 * A trip with no budget is the normal starting state, not a gap to nag about:
 * the total stands on its own and the organizer gets a quiet way in.
 *
 * **The card answers "on what" as well as "how much".** The breakdown at the
 * bottom is part of this card rather than a fourth one in the rail on purpose:
 * they are one question, and a rival card is exactly the mistake the 2026-08-06
 * redesign was undoing.
 */
export function SpendMeter({
  tripId,
  totalCents,
  spentCents,
  plannedCents,
  budgetCents,
  byCategory,
  headcount,
  draftCount,
  currency,
  canEdit,
}: {
  tripId: string;
  /** Everything logged, priced drafts included. */
  totalCents: number;
  /** The part of it that is in the ledger — money somebody actually paid. */
  spentCents: number;
  /** Guesses on rows nobody has priced. Not money — see TripBudget. */
  plannedCents: number;
  budgetCents: number | null;
  /** Totals per category, dearest first. */
  byCategory: CategorySpend[];
  /** The roster minus anyone who said they are not coming. */
  headcount: number;
  draftCount: number;
  currency: string;
  canEdit: boolean;
}) {
  const [editing, setEditing] = useState(false);

  // Priced but nobody has handed the money over — the gap between the two
  // labelled numbers above. Named for what it is rather than "planned", which
  // on this screen now means the estimates on *un*priced rows.
  const unpaidCents = totalCents - spentCents;

  const percent = meterPercent(totalCents, budgetCents);
  const tone = meterTone(percent);
  const overBudget = budgetCents !== null && totalCents > budgetCents;
  // Capped for the bar's width only. The number beside it still tells the
  // truth, and a bar that ran past its track would just be a rendering bug.
  const filled = Math.min(100, percent);

  /**
   * Roughly what one person is in for, if the plan holds.
   *
   * Deliberately phrased as a forecast rather than as anybody's share. The stat
   * this replaces was removed for exactly that confusion: it averaged real
   * spend over everyone attending and called it "per head", so on a subset
   * split it told people they owed something they did not. This one divides a
   * *target* — the budget where there is one, otherwise everything logged and
   * everything still guessed — and says so beside the number.
   *
   * It is the answer to the question the group asks before leaving, which
   * nothing on this page answered: how much should everyone bring.
   */
  const forecastCents =
    budgetCents !== null ? budgetCents : totalCents + plannedCents;
  const perHeadCents =
    headcount > 0 && forecastCents > 0
      ? Math.round(forecastCents / headcount)
      : null;

  return (
    <section
      data-testid="spend-meter"
      // Not sticky, and that was a bug rather than a decision. Sticking *this*
      // panel inside the rail pinned it while its two siblings kept scrolling —
      // straight underneath it, since a panel has a solid `bg-card`. It read as
      // the trip total eating the rest of the rail. The whole column is what
      // freezes now; see the page.
      className={cn(PANEL, PANEL_HERO)}
    >
      <PanelHead
        hero
        icon={Wallet}
        action={
          canEdit &&
          !editing && (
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
          )
        }
      >
        The trip so far
      </PanelHead>

      <p className="flex flex-wrap items-baseline gap-x-1.5">
        <span
          data-testid="budget-spent"
          className="tabular font-display text-2xl font-semibold"
        >
          {formatCents(spentCents, currency)}
        </span>
        <span className="text-xs text-muted-foreground">paid so far</span>
      </p>

      {/* The forward-looking figure, kept and labelled rather than promoted.
          `budget-total` stays on it: this is still the number the bar measures
          and the number a priced draft lands in, which is what the specs are
          asserting when they check that logging something moved the total.

          At the body register rather than the fine one. It is the line that
          qualifies the hero above it, and at `text-xs` it sat in the same
          visual class as the hints at the bottom of the card — which is most of
          why this screen read as small grey text with two large numbers in it. */}
      <p className="tabular text-[0.8125rem] text-muted-foreground">
        <span
          data-testid="budget-total"
          className={cn("font-medium", overBudget ? "text-destructive" : "text-foreground")}
        >
          {formatCents(totalCents, currency)}
        </span>{" "}
        committed
        {budgetCents !== null && <> of {formatCents(budgetCents, currency)}</>}
        {unpaidCents > 0 && (
          <>
            {" · "}
            <span className="font-medium text-foreground">
              {formatCents(unpaidCents, currency)}
            </span>{" "}
            not paid yet
          </>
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
            {/* Three states rather than two. The old bar went straight from
                primary to destructive the moment the budget was passed, so the
                only warning anybody got arrived after it was too late to act
                on. The amber band is where "shall we all chip in another
                round" gets said. It never blocks a write — see lib/budget/meter.ts. */}
            <div
              className={cn("h-full rounded-full transition-[width]", METER_FILL[tone])}
              style={{ width: `${Math.max(filled, totalCents > 0 ? 2 : 0)}%` }}
            />
          </div>
          <p className={cn("tabular text-[0.8125rem]", METER_TEXT[tone])}>
            {overBudget
              ? `${formatCents(totalCents - budgetCents, currency)} over`
              : `${formatCents(budgetCents - totalCents, currency)} left`}
            {tone === "warn" && (
              <span className="text-muted-foreground"> · {percent}% of the budget</span>
            )}
          </p>
        </>
      )}

      {perHeadCents !== null && (
        <p
          data-testid="per-head-estimate"
          className="tabular text-[0.8125rem] text-muted-foreground"
        >
          <span className="font-medium text-foreground">
            ≈ {formatCents(perHeadCents, currency)}
          </span>{" "}
          each ·{" "}
          {budgetCents !== null
            ? `the budget over ${pluralize(headcount, "person", "people")}`
            : `logged and planned, over ${pluralize(headcount, "person", "people")}`}
        </p>
      )}

      <CategorySplit categories={byCategory} currency={currency} />

      {draftCount > 0 && (
        <p className="text-xs text-muted-foreground" data-testid="draft-nudge">
          {/* Counted in the total above and deliberately not in the balances: a
              share with nobody on the paying side would push the trip off zero.
              Saying so is what keeps the two numbers from looking like a bug.

              The explicit {" "} is load-bearing. This read "2 expensesstill
              missing an amount" on screen for as long as the nudge has
              existed: a text node that opens with a space, immediately after
              an expression container that is itself preceded by a JSX comment,
              loses that space in compilation. Nothing about it looks wrong in
              the source, which is why it survived every review of this file. */}
          {pluralize(draftCount, "expense")}
          {" "}
          still missing an amount or who paid — counted in the total, not yet in
          anyone&rsquo;s balance.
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
