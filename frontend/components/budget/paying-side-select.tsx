"use client";

import { useOptimistic, useTransition } from "react";
import { PiggyBank } from "lucide-react";
import { toast } from "sonner";

import { assignPayer } from "@/app/actions/expenses";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { displayNameOf, initialsOf } from "@/lib/auth/display";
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
 * colour. Now: amber where nobody is named, plain ink everywhere else.
 *
 * **The pot used to be drawn muted, and that stopped being right when it became
 * the default (2026-08-12).** Grey is how this product draws *unset*, so the
 * answer most rows now carry read as a missing answer — the control looked
 * unfinished on exactly the rows where nothing was wrong. It takes full ink and
 * a `PiggyBank` in the same 20px circle a person's initials get, so the two
 * possible answers are the same shape and only the face differs. The one state
 * still drawn as a blank is the blank.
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
  //
  // **"The pot", not "The fund" (2026-08-12).** Every other surface on this
  // screen calls it the pot — the panel, the money bar, every line of the
  // settling-up copy — and this control and the dialog were the last two places
  // saying the other word. One thing, one name; the stored value is still
  // `FUND_ID` and no data changed.
  const items = [
    { value: "", label: "Who paid?" },
    { value: FUND_ID, label: "The pot" },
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
  // The name behind the value, or null for the pot and for nobody-yet: the pot
  // draws its own glyph below, and the blank stays a blank.
  const personName =
    shown === "" || shown === FUND_ID
      ? null
      : (items.find((item) => item.value === shown)?.label ?? null);

  // The pot is the default paying side since 2026-08-12, so this is now the
  // state most rows are in — and muted grey was the wrong dress for it. Grey is
  // how this product draws *unset*, so the ordinary answer read as a missing
  // one, which is most of what made the control look half-finished. Full ink and
  // a glyph instead: it is an answer, just not an interesting one.
  const tone =
    shown === ""
      ? "border-transparent bg-status-maybe/40 font-medium text-foreground ring-1 ring-status-maybe"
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
          // 6rem clipped its own unanswered label to "Who pai…", which is the
          // one state on this control that has to be readable at a glance.
          "w-auto min-w-0 max-w-[9rem] gap-1.5 px-1.5 data-disabled:opacity-60",
          tone,
        )}
      >
        {/* A face, once there is a person behind the value. "Who paid" is a
            question about a human, and answering it with a name in the same
            grey as the label beside it is what made this control read as
            metadata rather than as the answer. Not for the fund, which is not a
            person and has no initials worth inventing, and not for the
            unanswered state, whose whole job is to look like a blank. */}
        {personName && (
          <Avatar className="size-5 shrink-0">
            <AvatarFallback className="bg-secondary text-[0.5rem] font-medium text-secondary-foreground">
              {initialsOf(personName)}
            </AvatarFallback>
          </Avatar>
        )}

        {/* The pot's face. Same 20px circle a person gets, so the two answers
            sit on one line rather than one having a portrait and the other a
            bare word — and it is `PiggyBank`, the glyph `PotPanel` already
            heads the pot with, so the two are visibly the same thing. */}
        {shown === FUND_ID && (
          <span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-secondary text-secondary-foreground">
            <PiggyBank className="size-3" aria-hidden />
          </span>
        )}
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
