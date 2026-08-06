"use client";

import { useState, useTransition } from "react";
import { Trash2 } from "lucide-react";
import { toast } from "sonner";

import { deleteContribution, recordContribution } from "@/app/actions/fund";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Field } from "@/components/shared/field";
import { SubmitButton } from "@/components/shared/submit-button";
import { displayNameOf } from "@/lib/auth/display";
import type { FundContribution, MemberWithProfile } from "@/lib/data/types";
import type { FundState } from "@/lib/data/expenses";
import { formatCents, pluralize } from "@/lib/format";
import { idleState } from "@/lib/forms";
import { cn } from "@/lib/utils";

/**
 * The common pot: what went in, what has come out, what should be left (F6).
 *
 * Worth showing separately from balances even though it is *in* the balances.
 * "The fund is down to 200,000" is the question somebody asks at a counter,
 * standing up, and answering it by reading a settlement list backwards is not
 * an answer. The number below and the fund's row in the settlement list are the
 * same arithmetic seen from two ends — see FUND_ID in lib/settlement.ts.
 *
 * Recording a contribution is the organizer's job for other people and anyone's
 * job for themselves; the form only offers the roster when the viewer is the
 * organizer, matching what app/actions/fund.ts will allow.
 */
export function FundPanel({
  tripId,
  fund,
  contributions,
  members,
  currency,
  viewerId,
  isOrganizer,
  daysLeft,
}: {
  tripId: string;
  fund: FundState;
  contributions: FundContribution[];
  members: MemberWithProfile[];
  currency: string;
  viewerId: string;
  isOrganizer: boolean;
  /**
   * How long the pot lasts at the rate it has been going, or null when that
   * cannot be said honestly — the trip has not started, or nothing has come out
   * of the fund yet.
   *
   * Computed on the server and handed down as a number, never derived here.
   * "Today" on the client is the *viewer's* date, and a component that worked
   * it out itself would render one answer on the server and another in the
   * browser — the same hydration mismatch the locale rule in lib/format.ts
   * exists to prevent (REG-12).
   */
  daysLeft: number | null;
}) {
  const [amount, setAmount] = useState("");
  const [userId, setUserId] = useState(viewerId);
  const [error, setError] = useState<string | null>(null);
  const [showContributions, setShowContributions] = useState(true);
  const [pending, startTransition] = useTransition();

  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;

    const formData = new FormData();
    formData.set("tripId", tripId);
    formData.set("userId", isOrganizer ? userId : viewerId);
    formData.set("amount", amount);

    startTransition(async () => {
      const result = await recordContribution(idleState, formData);
      if (result.ok) {
        setAmount("");
        setError(null);
        if (result.message) toast.success(result.message);
        return;
      }
      setError(result.fieldErrors?.amount ?? result.error ?? null);
    });
  }

  // How much of what went in has gone back out. Capped for the bar's width; the
  // overdrawn case is carried by the colour and by the number, which stays true.
  const used =
    fund.contributedCents > 0
      ? Math.min(100, Math.round((fund.spentCents / fund.contributedCents) * 100))
      : 0;

  return (
    <div className="grid gap-3 rounded-xl border border-border bg-card p-4">
      <h2 className="font-mono text-[0.6875rem] font-medium uppercase tracking-[0.14em] text-muted-foreground">
        The fund
      </h2>

      {/* The hero number, because it is the one somebody asks for standing at a
          counter. Reading it off a settlement list backwards is not an answer. */}
      <p className="flex flex-wrap items-baseline gap-x-1.5">
        <span
          className={cn(
            "tabular font-display text-2xl font-semibold",
            fund.remainingCents < 0 && "text-destructive",
          )}
          data-testid="fund-remaining"
        >
          {formatCents(fund.remainingCents, currency)}
        </span>
        <span className="text-xs text-muted-foreground">
          {fund.remainingCents < 0 ? "overdrawn" : "left in the pot"}
        </span>
      </p>

      {fund.contributedCents > 0 && (
        <div
          className="h-1.5 overflow-hidden rounded-full bg-muted"
          role="progressbar"
          aria-valuenow={used}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-label="Fund used"
        >
          <div
            className={cn(
              "h-full rounded-full transition-[width]",
              fund.remainingCents < 0 ? "bg-destructive" : "bg-primary",
            )}
            style={{ width: `${Math.max(used, fund.spentCents > 0 ? 2 : 0)}%` }}
          />
        </div>
      )}

      <p className="tabular text-xs text-muted-foreground">
        {formatCents(fund.contributedCents, currency)} in
        {" · "}
        {formatCents(fund.spentCents, currency)} spent
        {/* The line that starts the "everyone chip in another 500k"
            conversation, which is the whole reason a pot exists. */}
        {daysLeft !== null && fund.remainingCents > 0 && (
          <>
            {" · "}
            <span className="text-foreground">
              {daysLeft < 1
                ? "under a day left at this rate"
                : `~${pluralize(Math.floor(daysLeft), "day")} left at this rate`}
            </span>
          </>
        )}
      </p>

      {contributions.length > 0 && (
        <details
          className="group"
          data-testid="contribution-details"
          // Open to start with. Collapsing it by default was the first attempt
          // and it was the wrong default: "who has chipped in and who has not"
          // is the question the fund exists to answer before a trip, and a
          // disclosure hid exactly that. The control stays, for the trip where
          // the list is long enough to push the form off the rail.
          open={showContributions}
          onToggle={(event) => setShowContributions(event.currentTarget.open)}
        >
          <summary className="cursor-pointer text-xs text-muted-foreground marker:content-[''] hover:text-foreground">
            {pluralize(contributions.length, "top-up")}
            <span
              aria-hidden
              className="ml-1.5 inline-block transition-transform group-open:rotate-90"
            >
              &rsaquo;
            </span>
          </summary>
          <ul className="grid gap-1.5 pt-2" data-testid="contribution-list">
            {contributions.map((contribution) => (
              <ContributionRow
                key={contribution.id}
                tripId={tripId}
                contribution={contribution}
                currency={currency}
                canRemove={isOrganizer || contribution.created_by === viewerId}
              />
            ))}
          </ul>
        </details>
      )}

      <form onSubmit={submit} className="grid gap-2">
        <div className="flex flex-wrap items-end gap-2">
          {isOrganizer && (
            <Field name="contributionUserId" label="Who put it in" required className="min-w-40 flex-1">
              <select
                id="contributionUserId"
                value={userId}
                disabled={pending}
                onChange={(event) => setUserId(event.target.value)}
                className="h-9 w-full cursor-pointer rounded-md border border-input bg-transparent px-3 text-sm"
              >
                {members.map((member) => (
                  <option key={member.user_id} value={member.user_id}>
                    {displayNameOf(member.user)}
                  </option>
                ))}
              </select>
            </Field>
          )}

          <Field name="contributionAmount" label="Amount" required className="min-w-32 flex-1">
            <Input
              id="contributionAmount"
              value={amount}
              disabled={pending}
              onChange={(event) => setAmount(event.target.value)}
              placeholder="500k"
              className="h-9"
            />
          </Field>

          <SubmitButton pending={pending} className="h-9">
            Add to fund
          </SubmitButton>
        </div>

        {error && (
          <p role="alert" className="text-xs text-destructive">
            {error}
          </p>
        )}
      </form>
    </div>
  );
}

function ContributionRow({
  tripId,
  contribution,
  currency,
  canRemove,
}: {
  tripId: string;
  contribution: FundContribution;
  currency: string;
  canRemove: boolean;
}) {
  const [pending, startTransition] = useTransition();

  function remove() {
    const formData = new FormData();
    formData.set("tripId", tripId);
    formData.set("contributionId", contribution.id);

    startTransition(async () => {
      const result = await deleteContribution(idleState, formData);
      if (result.error) toast.error(result.error);
      else if (result.message) toast.success(result.message);
    });
  }

  return (
    <li
      data-testid="contribution-row"
      className="flex items-center gap-2 rounded-lg bg-muted/40 px-2.5 py-1.5 text-sm"
    >
      <span className="min-w-0 flex-1 truncate">
        {displayNameOf(contribution.user)}
      </span>
      <span className="tabular font-medium">
        {formatCents(contribution.amount_cents, currency)}
      </span>
      {canRemove && (
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          disabled={pending}
          onClick={remove}
          aria-label={`Remove ${displayNameOf(contribution.user)}'s contribution`}
          className="text-muted-foreground hover:bg-destructive/15 hover:text-destructive"
        >
          <Trash2 className="size-3.5" aria-hidden />
        </Button>
      )}
    </li>
  );
}
