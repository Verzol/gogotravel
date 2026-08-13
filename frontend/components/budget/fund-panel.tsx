"use client";

import { useState, useTransition } from "react";
import { Trash2 } from "lucide-react";
import { toast } from "sonner";

import { deleteContribution, recordContribution } from "@/app/actions/fund";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Field } from "@/components/shared/field";
import { SelectInput } from "@/components/shared/select-input";
import { SubmitButton } from "@/components/shared/submit-button";
import { displayNameOf } from "@/lib/auth/display";
import { METER_FILL, meterPercent, meterTone } from "@/lib/budget/meter";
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
 * Split into a summary and a ledger so PotPanel can put the deposit checklist
 * between them: a deposit target is the fund's contribution side with a goal
 * attached, and rendering the two as separate cards made one pot read as two
 * systems.
 */

/** The hero number and the two rates that qualify it. */
export function FundSummary({
  fund,
  currency,
  daysLeft,
}: {
  fund: FundState;
  currency: string;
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
  // How much of what went in has gone back out. Capped for the bar's width; the
  // overdrawn case is carried by the colour and by the number, which stays true.
  const percent = meterPercent(fund.spentCents, fund.contributedCents);
  const used = Math.min(100, percent);
  // The same three bands the spend meter uses, so a pot at 85% and a budget at
  // 85% look alike — they are the same warning and were two hand-written rules.
  // Overdrawn forces the top band whatever the arithmetic says: a fund that has
  // spent money nobody paid in divides by nothing and would come out "ok".
  const tone = fund.remainingCents < 0 ? "over" : meterTone(percent);

  return (
    <>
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
          {/* "left", not "left in the pot": the panel's own heading two lines
              up says which pot this is. */}
          {fund.remainingCents < 0 ? "overdrawn" : "left"}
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
              METER_FILL[tone],
            )}
            style={{ width: `${Math.max(used, fund.spentCents > 0 ? 2 : 0)}%` }}
          />
        </div>
      )}

      {/* The body register, not the fine one: this is the line that qualifies
          the hero above it, and it was sitting at the same size as the hints. */}
      <p className="tabular text-[0.8125rem] text-muted-foreground">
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
                ? "under a day at this rate"
                : `~${pluralize(Math.floor(daysLeft), "day")} at this rate`}
            </span>
          </>
        )}
      </p>
    </>
  );
}

/**
 * Who has chipped in, and the box for chipping in.
 *
 * Recording a contribution is the organizer's job for other people and anyone's
 * job for themselves; the form only offers the roster when the viewer is the
 * organizer, matching what app/actions/fund.ts will allow.
 */
export function FundLedger({
  tripId,
  contributions,
  members,
  currency,
  viewerId,
  isOrganizer,
  closed,
}: {
  tripId: string;
  contributions: FundContribution[];
  members: MemberWithProfile[];
  currency: string;
  viewerId: string;
  isOrganizer: boolean;
  /** The book is closed: the list of what went in stays, the box goes. */
  closed: boolean;
}) {
  return (
    <div className="grid gap-3">
      {contributions.length > 0 && (
        <ul className="grid gap-1.5" data-testid="contribution-list">
          {contributions.map((contribution) => (
            <ContributionRow
              key={contribution.id}
              tripId={tripId}
              contribution={contribution}
              currency={currency}
              canRemove={
                !closed && (isOrganizer || contribution.created_by === viewerId)
              }
            />
          ))}
        </ul>
      )}

      {/* A closed book keeps its history and loses its box. The form is a
          component of its own so its four pieces of state stop existing with
          it, rather than sitting behind a conditional render holding a
          half-typed amount nobody can submit. */}
      {!closed && (
        <ContributionForm
          tripId={tripId}
          members={members}
          viewerId={viewerId}
          isOrganizer={isOrganizer}
        />
      )}
    </div>
  );
}

/** The box for chipping in. */
function ContributionForm({
  tripId,
  members,
  viewerId,
  isOrganizer,
}: {
  tripId: string;
  members: MemberWithProfile[];
  viewerId: string;
  isOrganizer: boolean;
}) {
  const [amount, setAmount] = useState("");
  const [userId, setUserId] = useState(viewerId);
  const [error, setError] = useState<string | null>(null);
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

  return (
    <form onSubmit={submit} className="grid gap-2">
      <div className="flex flex-wrap items-end gap-2">
        {isOrganizer && (
          <Field
            name="contributionUserId"
            label="Who put it in"
            required
            className="min-w-40 flex-1"
          >
            <SelectInput
              id="contributionUserId"
              value={userId}
              disabled={pending}
              onValueChange={setUserId}
              options={members.map((member) => ({
                value: member.user_id,
                label: displayNameOf(member.user),
              }))}
            />
          </Field>
        )}

        <Field
          name="contributionAmount"
          label="Amount"
          required
          className="min-w-32 flex-1"
        >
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
