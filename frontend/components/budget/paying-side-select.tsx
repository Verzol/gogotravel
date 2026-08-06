"use client";

import { useOptimistic, useTransition } from "react";
import { toast } from "sonner";

import { assignPayer } from "@/app/actions/expenses";
import { displayNameOf } from "@/lib/auth/display";
import type { MemberWithProfile } from "@/lib/data/types";
import { FUND_ID } from "@/lib/settlement";
import { idleState } from "@/lib/forms";
import { cn } from "@/lib/utils";

/**
 * Who covered this — the one control that moves an expense into the ledger.
 *
 * Three states, and the colour is the point: the whole screen can be scanned
 * for grey to find what still needs deciding, which is the job the organizer
 * actually has at the end of a day. Amber for somebody fronting cash is a
 * flag rather than a warning — that money is owed back to a person.
 *
 * A native <select>, deliberately. It is one tap on a phone, it is what a
 * screen reader already knows how to drive, and `selectOption` in the specs
 * addresses it directly.
 *
 * Changing it saves immediately with no confirm step. The value paints
 * optimistically and a refusal both reverts it and says why — a dropdown that
 * silently did nothing is indistinguishable from a broken one, which is the
 * same rule TimelineBoard follows for a dropped card.
 */
export function PayingSideSelect({
  tripId,
  expenseId,
  description,
  value,
  members,
  disabled,
}: {
  tripId: string;
  expenseId: string;
  description: string;
  /** A user id, FUND_ID, or "" for nobody yet. */
  value: string;
  members: MemberWithProfile[];
  disabled?: boolean;
}) {
  const [pending, startTransition] = useTransition();
  const [shown, setShown] = useOptimistic(value);

  function change(next: string) {
    const formData = new FormData();
    formData.set("tripId", tripId);
    formData.set("expenseId", expenseId);
    formData.set("paidBy", next);

    startTransition(async () => {
      setShown(next);
      const result = await assignPayer(idleState, formData);
      // No revert on failure: useOptimistic drops back to `value` on its own
      // when the transition ends, and the revalidation that follows a success
      // is what makes the new value real.
      if (!result.ok && result.error) toast.error(result.error);
    });
  }

  const tone =
    shown === ""
      ? "border-dashed border-border bg-transparent text-muted-foreground"
      : shown === FUND_ID
        ? "border-transparent bg-sky-100 text-sky-900 dark:bg-sky-950 dark:text-sky-200"
        : "border-transparent bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200";

  return (
    <select
      value={shown}
      disabled={disabled || pending}
      onChange={(event) => change(event.target.value)}
      aria-label={`Who paid for ${description}`}
      data-testid="paying-side"
      className={cn(
        "h-7 max-w-[10rem] cursor-pointer truncate rounded-full border px-2.5 text-xs font-medium",
        "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
        "disabled:cursor-not-allowed disabled:opacity-60",
        tone,
      )}
    >
      <option value="">Who paid?</option>
      <option value={FUND_ID}>The fund</option>
      {members.map((member) => (
        <option key={member.user_id} value={member.user_id}>
          {displayNameOf(member.user)}
        </option>
      ))}
    </select>
  );
}
