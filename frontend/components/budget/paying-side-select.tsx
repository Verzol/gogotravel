"use client";

import { useOptimistic, useTransition } from "react";
import { toast } from "sonner";

import { assignPayer } from "@/app/actions/expenses";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { displayNameOf } from "@/lib/auth/display";
import type { MemberWithProfile } from "@/lib/data/types";
import { FUND_ID } from "@/lib/settlement";
import { idleState } from "@/lib/forms";
import { cn } from "@/lib/utils";

/**
 * Who covered this — the one control that moves an expense into the ledger.
 *
 * Three states, and the colour is the point: the whole screen gets scanned to
 * find what still needs deciding, which is the job the organizer actually has
 * at the end of a day.
 *
 * **The unanswered state is the loud one, and it is the only fill in the row.**
 * It used to be the other way round — grey for undecided, a saturated tint for
 * every answered row — so twelve settled expenses carried twelve coloured pills
 * and the one row that needed a decision was the grey one hiding among them. A
 * scan cannot work when the signal is the absence of colour and the noise is
 * colour. Now: amber where nobody is named, plain ink where a person is (they
 * are out of pocket, which is worth full contrast), muted where the pot paid
 * (the ordinary case, and the least interesting fact on the row).
 *
 * Amber is `--status-maybe`, used the only way that token may be used — as a
 * fill behind text, never as text. It is the same colour the row's own margin
 * mark uses for the same reason, so a draft reads as one flag rather than two.
 *
 * One tap on a phone, and something a screen reader already knows how to drive.
 * It draws its own list rather than the platform's — see
 * `components/ui/select.tsx` for why — so specs reach it through `chooseOption`
 * rather than `selectOption`.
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

  // The trigger shows a label, not the id it stores — without this map it would
  // read as a uuid. Same list the popup renders, built once.
  const items = [
    { value: "", label: "Who paid?" },
    { value: FUND_ID, label: "The fund" },
    ...members.map((member) => ({
      value: member.user_id,
      label: displayNameOf(member.user),
    })),
  ];

  // The unanswered state is the only thing on a row that has to survive a scan,
  // and as of 2026-08-10 it can no longer do that on fill alone: the category
  // chip beside it is a tinted pill again, so "the coloured one" stops being a
  // description of anything. The ring is the answer — a *shape* difference that
  // nothing else on the row has, on top of a stronger amber than before. If the
  // category chip ever goes back to a bare dot, this can go back to a plain fill.
  const tone =
    shown === ""
      ? "border-transparent bg-status-maybe/40 font-medium text-foreground ring-1 ring-status-maybe"
      : shown === FUND_ID
        ? "border-transparent bg-transparent text-muted-foreground"
        : "border-transparent bg-transparent text-foreground";

  return (
    <Select
      value={shown}
      items={items}
      disabled={disabled || pending}
      onValueChange={(next) => change(next as string)}
    >
      <SelectTrigger
        size="pill"
        aria-label={`Who paid for ${description}`}
        data-testid="paying-side"
        className={cn(
          "w-auto min-w-0 max-w-[6rem] px-1.5 data-disabled:opacity-60",
          tone,
        )}
      >
        <SelectValue className="truncate" />
      </SelectTrigger>
      <SelectContent align="end">
        {items.map((item) => (
          <SelectItem key={item.value} value={item.value}>
            {item.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
