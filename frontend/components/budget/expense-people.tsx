"use client";

import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { displayNameOf, initialsOf } from "@/lib/auth/display";
import type { ExpenseWithShares, MemberWithProfile } from "@/lib/data/types";
import { formatCents } from "@/lib/format";
import { cn } from "@/lib/utils";

/**
 * Who is carrying this cost, as faces.
 *
 * **This is the half of a trip budget a spreadsheet cannot do**, and until
 * 2026-08-11 the row said it in the quietest way available: `Split 1 of 1 · you
 * ₫500,000`, grey, 13px, dotted-underlined, wedged between a category chip and
 * a note. A sheet already does description, quantity, unit price and a total
 * better than any web app will; what it has never done is know who paid and
 * work out who owes whom. Printing that as the smallest text on the row is
 * hiding the one column the product is for.
 *
 * So the detail leads with two labelled lines — who paid, and who is sharing —
 * and the second one is a row of faces. Faces because the question is "am I in
 * this one, and who else is", and a count answers neither: `3 of 5` says
 * somebody is missing without saying who, which is the single most cited
 * complaint about this class of app. The count stays beside them, because
 * *whether three is everybody* is the follow-up and the faces alone do not say
 * it on a large trip.
 *
 * The viewer's own face is ringed, so finding yourself in the row costs no
 * reading at all.
 */
export function SharedBy({
  expense,
  members,
  currency,
  viewerId,
  onEdit,
}: {
  expense: ExpenseWithShares;
  members: MemberWithProfile[];
  currency: string;
  viewerId: string;
  /** Opens the dialog, which is the only place an uneven split can be set. */
  onEdit?: () => void;
}) {
  const nameOf = (userId: string) =>
    displayNameOf(
      members.find((member) => member.user_id === userId)?.user ?? null,
    );

  const shares = expense.shares;

  /**
   * Everyone pays the same, so one number describes the whole row.
   *
   * Worth testing rather than assuming: an uneven split is the case the dialog
   * exists for, and printing "₫166,667 each" over four different amounts would
   * be a wrong number in the one place somebody is checking they were not
   * overcharged.
   */
  const even =
    shares.length > 0 &&
    shares.every((share) => share.amount_cents === shares[0].amount_cents);

  const label =
    shares.length === 0
      ? "Nobody yet"
      : `${shares.length} of ${members.length}`;

  const body = (
    <>
      <span className="flex -space-x-1.5">
        {shares.map((share) => {
          const name = nameOf(share.user_id);
          return (
            <Avatar
              key={share.user_id}
              // The name is on the element rather than only in the initials:
              // "TA" is not a person, and two travellers can share initials.
              title={`${name} · ${formatCents(share.amount_cents, currency)}`}
              className={cn(
                "size-6 shrink-0 ring-2 ring-card",
                share.user_id === viewerId && "ring-primary",
              )}
            >
              <AvatarFallback className="bg-secondary text-[0.5625rem] font-medium text-secondary-foreground">
                {initialsOf(name)}
              </AvatarFallback>
            </Avatar>
          );
        })}
      </span>

      <span className="tabular text-[0.8125rem] text-muted-foreground">
        {label}
        {shares.length > 1 && (
          <>
            {" · "}
            {even
              ? `${formatCents(shares[0].amount_cents, currency)} each`
              : "split unevenly"}
          </>
        )}
      </span>
    </>
  );

  return (
    <PeopleLine label="Shared by">
      {/* The faces are themselves the way in to changing the split — one job,
          one element. There used to be a separate "change" link beside the
          sentence, which is what made the old meta line long enough to wrap.
          Its accessible name avoids the word "split" on purpose: an unqualified
          `getByLabel("Split")` would otherwise match the dialog's own control,
          the same trap the fund panel's "Amount" sets in fixtures.ts. */}
      {onEdit ? (
        <button
          type="button"
          onClick={onEdit}
          data-testid="expense-split"
          aria-label={`Change how ${expense.description} is shared`}
          className="flex cursor-pointer items-center gap-2 rounded px-1 py-0.5 hover:bg-muted"
        >
          {body}
        </button>
      ) : (
        <span data-testid="expense-split" className="flex items-center gap-2 px-1">
          {body}
        </span>
      )}
    </PeopleLine>
  );
}

/**
 * One labelled line in the detail: the label at the left edge, its answer at the
 * right one.
 *
 * **Both edges, since 2026-08-12.** It was a fixed 4.5rem label column with the
 * answer straight after it, which lined the answers up but left every one of
 * them huddled against the left margin of a 600px card with two thirds of the
 * width empty — a block of short fragments in the top-left corner of a wide
 * white box. Pushing the answer to the right edge costs nothing and lines them
 * up just as well (against the other margin), and it is the same shape as the
 * line above it, where the description is left and the numbers are right. The
 * whole card now reads as one small table rather than a line plus a huddle.
 */
export function PeopleLine({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex min-h-7 items-center justify-between gap-3">
      <span className="shrink-0 text-[0.8125rem] text-muted-foreground">
        {label}
      </span>
      <span className="flex min-w-0 items-center justify-end gap-2">
        {children}
      </span>
    </div>
  );
}
