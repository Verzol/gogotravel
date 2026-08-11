"use client";

import { useState, useTransition } from "react";
import { Check } from "lucide-react";
import { toast } from "sonner";

import { setTripDeposit } from "@/app/actions/trips";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { SubmitButton } from "@/components/shared/submit-button";
import { displayNameOf } from "@/lib/auth/display";
import type { FundContribution, MemberWithProfile } from "@/lib/data/types";
import { formatCents, pluralize } from "@/lib/format";
import { idleState } from "@/lib/forms";
import { cn } from "@/lib/utils";

/**
 * Who has put their deposit in, and who has not.
 *
 * Before a trip the money question is not who owes whom — nothing has been
 * spent yet, so every balance is zero and the whole settling-up panel has
 * nothing to say. The question is whether everyone has paid their share of the
 * deposit, and the only way to answer it otherwise is to read the contribution
 * list and do the arithmetic per person.
 *
 * So this is a checklist, not a ledger. It reads the fund contributions that
 * are already on the page and compares each person's total against one target.
 *
 * **These pieces are halves, not a panel.** A deposit is a target for fund
 * contributions and nothing else — the docstring here has said so since it was
 * written — but it used to render as its own card beside the fund's card, so
 * one pot arrived on screen as two systems with two visual languages and no
 * stated relationship. PotPanel is where they are one thing again; this file
 * keeps the arithmetic and the roster.
 *
 * Per head rather than a total: that is the number people are actually asked
 * for, and a total would have to be divided by a headcount that keeps moving
 * while members are still joining.
 */

/** What each person has put in, and who is still short of the target. */
export function depositStanding(
  members: MemberWithProfile[],
  contributions: FundContribution[],
  depositPerHeadCents: number,
) {
  const paidBy = new Map<string, number>();
  for (const contribution of contributions) {
    paidBy.set(
      contribution.user_id,
      (paidBy.get(contribution.user_id) ?? 0) + contribution.amount_cents,
    );
  }

  // Anyone who has said they are not coming is not being asked for a deposit.
  // Undecided still counts: not having answered is not the same as being out.
  const asked = members.filter((member) => member.attendance !== "no");
  const outstanding = asked.filter(
    (member) => (paidBy.get(member.user_id) ?? 0) < depositPerHeadCents,
  );

  return { paidBy, asked, outstanding };
}

/** "2,000,000 each · waiting on 1 person" — the deposit in one line. */
export function DepositSummary({
  depositPerHeadCents,
  members,
  contributions,
  currency,
}: {
  depositPerHeadCents: number;
  members: MemberWithProfile[];
  contributions: FundContribution[];
  currency: string;
}) {
  const { outstanding } = depositStanding(members, contributions, depositPerHeadCents);

  return (
    <p className="text-[0.8125rem] text-muted-foreground" data-testid="deposit-panel">
      <span className="tabular font-medium text-foreground">
        {formatCents(depositPerHeadCents, currency)}
      </span>{" "}
      each ·{" "}
      {outstanding.length === 0 ? (
        <span data-testid="deposit-status">everyone has paid</span>
      ) : (
        <span data-testid="deposit-status">
          waiting on {pluralize(outstanding.length, "person", "people")}
        </span>
      )}
    </p>
  );
}

/** The checklist itself: one row per person being asked. */
export function DepositRoster({
  depositPerHeadCents,
  members,
  contributions,
  currency,
  viewerId,
}: {
  depositPerHeadCents: number;
  members: MemberWithProfile[];
  contributions: FundContribution[];
  currency: string;
  viewerId: string;
}) {
  const { paidBy, asked } = depositStanding(members, contributions, depositPerHeadCents);

  return (
    <ul className="grid gap-1" data-testid="deposit-list">
      {asked.map((member) => {
        const paid = paidBy.get(member.user_id) ?? 0;
        const done = paid >= depositPerHeadCents;
        const isViewer = member.user_id === viewerId;

        return (
          <li
            key={member.user_id}
            data-testid="deposit-row"
            data-paid={done ? "true" : undefined}
            className="flex items-center gap-2 text-sm"
          >
            <span
              aria-hidden
              className={cn(
                "grid size-4 shrink-0 place-items-center rounded-full border",
                done
                  ? "border-status-confirmed bg-status-confirmed/15 text-status-confirmed"
                  : "border-dashed border-border",
              )}
            >
              {done && <Check className="size-2.5" />}
            </span>
            <span className="min-w-0 truncate">
              {isViewer ? "You" : displayNameOf(member.user)}
            </span>
            <span
              className={cn(
                "tabular ml-auto text-xs",
                done ? "text-muted-foreground" : "text-foreground",
              )}
            >
              {/* What is still wanted, not what has arrived: a checklist is
                  read for what is left on it. */}
              {done
                ? formatCents(paid, currency)
                : `${formatCents(depositPerHeadCents - paid, currency)} to go`}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

/**
 * The target, as a field.
 *
 * Submitted by hand rather than through `<form action={…}>`, for the reason
 * recorded on components/budget/expense-dialog.tsx: React resets a form once
 * its action returns, refused or not.
 */
export function DepositField({
  tripId,
  depositPerHeadCents,
  currency,
  open,
  onOpen,
}: {
  tripId: string;
  depositPerHeadCents: number | null;
  currency: string;
  open: boolean;
  onOpen: (open: boolean) => void;
}) {
  const [value, setValue] = useState(
    depositPerHeadCents === null ? "" : String(depositPerHeadCents / 100),
  );
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;

    const formData = new FormData();
    formData.set("tripId", tripId);
    formData.set("deposit", value);

    startTransition(async () => {
      const result = await setTripDeposit(idleState, formData);
      if (result.ok) {
        setError(null);
        onOpen(false);
        if (result.message) toast.success(result.message);
        return;
      }
      setError(result.fieldErrors?.deposit ?? result.error ?? null);
    });
  }

  if (!open) {
    return (
      <Button
        type="button"
        variant="ghost"
        size="sm"
        onClick={() => onOpen(true)}
        data-testid="set-deposit"
        className="justify-self-start text-xs text-muted-foreground"
      >
        {depositPerHeadCents === null
          ? "Set a deposit per person"
          : "Change the deposit"}
      </Button>
    );
  }

  return (
    <form
      onSubmit={submit}
      className="grid gap-1.5 border-t border-border pt-3 first:border-t-0 first:pt-0"
    >
      <div className="flex items-end gap-2">
        <div className="grid flex-1 gap-1">
          <label
            htmlFor="tripDeposit"
            className="text-xs font-medium text-muted-foreground"
          >
            Deposit per person ({currency})
          </label>
          <Input
            autoFocus
            id="tripDeposit"
            value={value}
            disabled={pending}
            onChange={(event) => setValue(event.target.value)}
            aria-invalid={error ? true : undefined}
            placeholder="2tr"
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
          Leave it empty for no deposit.
        </p>
      )}
    </form>
  );
}
