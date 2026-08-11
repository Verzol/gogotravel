"use client";

import { useState, useTransition } from "react";
import { useDraggable } from "@dnd-kit/core";
import { CSS } from "@dnd-kit/utilities";
import {
  GripVertical,
  MapPin,
  MoreHorizontal,
  StickyNote,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";

import {
  deleteExpense,
  setExpenseEstimate,
  setExpenseNote,
} from "@/app/actions/expenses";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { CategorySelect } from "@/components/budget/category-select";
import { ExpenseDialog } from "@/components/budget/expense-dialog";
import { AmountCell, RateCells } from "@/components/budget/line-cells";
import { UNCATEGORISED, categoryKey } from "@/lib/budget/categories";
import { PayingSideSelect } from "@/components/budget/paying-side-select";
import { inLedger } from "@/lib/budget/ledger";
import type { ExpenseWithShares, MemberWithProfile } from "@/lib/data/types";
import { FUND_ID } from "@/lib/settlement";
import { formatCents } from "@/lib/format";
import { idleState } from "@/lib/forms";
import { cn } from "@/lib/utils";

/**
 * Controls that are there but not in the way.
 *
 * The pencil, the bin, an unset estimate, an unset rate and an empty note are
 * affordances rather than facts, and they earn their place only once somebody
 * is looking at that card. Printing "note" on all twelve was twelve invitations
 * to a job nobody had asked for.
 *
 * The rate is no longer one of them. It hid behind a hover as a `× rate` link
 * and was the single hardest thing on the page to find; the three numeric cells
 * are always on now (see LineCells), because a column of numbers you cannot see
 * is not a column.
 *
 * **`opacity-0`, never `hidden`, on the pointer path.** Playwright decides
 * visibility from the bounding box and `display`/`visibility`, so an element at
 * zero opacity is still visible *and still actionable* to it — suite K drives
 * `expense-estimate` and `expense-note` and the Edit/Delete
 * buttons without any hover choreography. `hidden` would fail those outright,
 * and `pointer-events-none` would fail actionability even at full opacity.
 * Below `lg` there is no hover to reveal anything with, so there it is a real
 * `hidden` behind the card's own toggle.
 */
const REVEAL =
  "max-lg:hidden lg:opacity-0 lg:transition-opacity lg:group-hover:opacity-100 lg:group-focus-within:opacity-100";

/**
 * One expense, as a card on the board that is also its own editing surface.
 *
 * A card arrives from quick-add with two blanks in it — no amount, nobody on
 * the paying side — and both are filled in here, in place, without opening
 * anything. The dialog still exists for uneven splits and dates; nothing
 * routine needs it.
 *
 * **Two lines, and the second one is quiet.** It was four — description, meta,
 * a rate strip, and a row holding two pickers — and three of them were mostly
 * air: `rate × 1 = ₫2,000,000` spanned the whole card for three short numbers,
 * and the category picker underneath repeated the heading of the band the card
 * was already sitting in. A card is now *what it was for* and *what it cost* on
 * one line, and everything that qualifies that on the next.
 *
 * **What earns a place on line two**: the paying side (the one control here
 * that can be unanswered, and the thing the board gets scanned for), the split
 * and your share, the fraction of its category, the outing, the note. What is
 * revealed rather than pinned: the rate while it is unset, the category picker,
 * the pencil and the bin.
 *
 * Do not put a fifth register in here. Three is the page's limit — hero, body,
 * fine — and the card uses all three already.
 *
 * **Each fact appears once.** The meta line used to open with "From the fund"
 * while the picker below it said "The fund". The picker *is* the payer; the
 * prose says only what no control already says.
 *
 * **The grip is the only thing that starts a drag.** Not an activation
 * distance on the whole card: this card holds two pickers, an inline amount
 * field and three chips that turn into forms, and a card-wide drag would fight
 * every one of them — worst on touch, where it would also fight the page
 * scroll. A handle costs one glyph and removes the entire class of problem.
 */
export function ExpenseRow({
  tripId,
  expense,
  members,
  activities,
  sections,
  categoryTotalCents,
  currency,
  viewerId,
  canManage,
  onCategoryChanged,
}: {
  tripId: string;
  expense: ExpenseWithShares;
  members: MemberWithProfile[];
  /** The timeline, so this card can name and change the outing it belongs to. */
  activities: { id: string; title: string }[];
  /** Every category on offer, so the picker matches the filter above it. */
  sections: string[];
  /** What this row's whole band comes to, for the share-of-category line. */
  categoryTotalCents: number;
  currency: string;
  viewerId: string;
  canManage: boolean;
  /** The board owns the write; this card only says which row moved and where. */
  onCategoryChanged: (expenseId: string, category: string | null) => void;
}) {
  const [pending, startTransition] = useTransition();
  const [confirming, setConfirming] = useState(false);
  const [editing, setEditing] = useState(false);
  // Touch has no hover. The toggle below `lg` is the only way in, and once it
  // is on it stays on for that card — a menu that closed itself after one edit
  // would make the second edit cost the same two taps as the first.
  const [revealed, setRevealed] = useState(false);

  const settled = inLedger(expense);
  const priced = expense.amount_cents !== null;
  const paidBy =
    expense.paid_from === "fund" ? FUND_ID : (expense.payer_id ?? "");

  const { attributes, listeners, setNodeRef, transform, isDragging } = useDraggable({
    id: expense.id,
    disabled: !canManage,
  });

  /**
   * What the split is, and what it costs *you*.
   *
   * "5 ways" was ambiguous in the one way that matters: it did not say whether
   * five was everybody. A person checking they had not been billed for a dinner
   * they skipped had to open the expense to find out, which is the single most
   * cited complaint about this class of app. "3 of 5" cannot be misread, and
   * the viewer's own share answers the question they actually came with.
   *
   * The sentence is itself the way in to changing it. It used to be followed by
   * a separate "change" link, which made the meta line long enough to wrap — one
   * job, one element. Its accessible name deliberately avoids the word "split":
   * an unqualified `getByLabel("Split")` would otherwise match it as well as the
   * dialog's own control, the same trap the fund panel's "Amount" sets for
   * `addExpense` in tests/support/fixtures.ts.
   */
  const yourShare = expense.shares.find((share) => share.user_id === viewerId);
  const splitText = `Split ${expense.shares.length} of ${members.length}${
    yourShare ? ` · you ${formatCents(yourShare.amount_cents, currency)}` : " · not you"
  }`;

  const activityTitle = expense.activity_id
    ? activities.find((activity) => activity.id === expense.activity_id)?.title
    : undefined;

  /**
   * What fraction of its category this one cost.
   *
   * The only fact on the card that cannot be worked out *from* the card — every
   * other clause is either printed elsewhere or arithmetic on two numbers
   * already in view. It answers the question the board is opened with one level
   * down: not "what are we spending on" but "what, inside Food, is doing it".
   *
   * `null` at 100%, which is the case on every category holding one row: a
   * share that is the whole is not a share, and a column of "100% of Stay" is
   * noise on exactly the rows that needed no explaining.
   */
  const share =
    expense.amount_cents !== null && categoryTotalCents > expense.amount_cents
      ? Math.round((expense.amount_cents / categoryTotalCents) * 100)
      : null;

  // The casing the band displays, not the raw column: "food" and "Food" are one
  // category everywhere else on this page and have to read as one here too.
  const categoryName =
    sections.find(
      (section) =>
        categoryKey(section) === categoryKey(expense.category ?? UNCATEGORISED),
    ) ?? UNCATEGORISED;

  function remove() {
    const formData = new FormData();
    formData.set("tripId", tripId);
    formData.set("expenseId", expense.id);

    startTransition(async () => {
      const result = await deleteExpense(idleState, formData);
      if (result.error) toast.error(result.error);
      else if (result.message) toast.success(result.message);
    });
  }

  return (
    <li
      ref={setNodeRef}
      style={{ transform: CSS.Translate.toString(transform) }}
      data-testid="expense-row"
      data-draft={settled ? undefined : "true"}
      className={cn(
        "group relative grid gap-0.5 rounded-lg border border-border bg-card px-3 py-2",
        // The original stays in place and goes quiet while the DragOverlay
        // carries the copy under the cursor. Removing it instead would collapse
        // the column mid-drag and move every drop target under the pointer.
        isDragging && "opacity-40",
      )}
    >
      {/* The margin mark. A dashed border round every unfinished card read as
          twelve broken boxes; one rule down the edge reads as "come back to
          this", which is what it means. Amber because that is the one colour on
          this screen reserved for something waiting on a decision. */}
      {!settled && (
        <span
          aria-hidden
          className="absolute inset-y-1.5 left-0 w-[3px] rounded-full bg-status-maybe"
        />
      )}

      <div className="flex items-start gap-1">
        {canManage && (
          <button
            type="button"
            {...attributes}
            {...listeners}
            data-testid="expense-grip"
            // Names the outcome, not the mechanism. "Drag handle" tells a
            // keyboard user nothing about what will happen; dnd-kit's own
            // instructions cover how to work it.
            aria-label={`Move ${expense.description} to another category`}
            className="-ml-1 shrink-0 cursor-grab touch-none rounded p-0.5 text-muted-foreground/60 hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring active:cursor-grabbing"
          >
            <GripVertical className="size-4" aria-hidden />
          </button>
        )}

        <p className="min-w-0 flex-1 truncate text-base font-medium">
          {expense.description}
        </p>

        {/* The total sits at the end of the description line, where it lines up
            with the band's own total above it and with every other row's. It
            used to have a line of its own carrying `rate × 1 =` across the whole
            card for three short numbers. */}
        <AmountCell
          tripId={tripId}
          expenseId={expense.id}
          description={expense.description}
          amountCents={expense.amount_cents}
          currency={currency}
          disabled={!canManage}
        />

        {canManage && !revealed && (
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            onClick={() => setRevealed(true)}
            aria-label={`Edit or delete ${expense.description}`}
            // Hover does the same job above `lg`, so this is the touch path only.
            className="-mr-1 shrink-0 text-muted-foreground lg:hidden"
          >
            <MoreHorizontal className="size-4" aria-hidden />
          </Button>
        )}

        {canManage && (
          <span
            className={cn("-mr-1 flex shrink-0 items-center", !revealed && REVEAL)}
          >
            {/* One dialog per card, two ways in: this pencil and the split
                sentence, which drives the same open state. */}
            <ExpenseDialog
              tripId={tripId}
              members={members}
              activities={activities}
              currency={currency}
              viewerId={viewerId}
              expense={expense}
              open={editing}
              onOpenChange={setEditing}
            />

            <AlertDialog open={confirming} onOpenChange={setConfirming}>
              <AlertDialogTrigger
                render={
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    disabled={pending}
                    aria-label={`Delete ${expense.description}`}
                    className="text-muted-foreground hover:bg-destructive/15 hover:text-destructive"
                  />
                }
              >
                <Trash2 className="size-4" aria-hidden />
              </AlertDialogTrigger>
              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle>
                    Delete &ldquo;{expense.description}&rdquo;?
                  </AlertDialogTitle>
                  <AlertDialogDescription>
                    It comes off everyone&rsquo;s balance, not just yours, and
                    there is no undo.
                  </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel>Keep it</AlertDialogCancel>
                  <AlertDialogAction
                    disabled={pending}
                    className="bg-destructive text-white hover:bg-destructive/90"
                    onClick={remove}
                  >
                    Delete
                  </AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          </span>
        )}
      </div>

      {/* Everything that qualifies the description, in one line. No date among
          it: the board is cut by category now, and a date nobody chose to see
          is the thing this screen dropped on purpose.

          The paying side leads it. That is the one control here that can be
          unanswered, and the whole board gets scanned for its amber — so it
          goes where a scan starts, not at the end of a row of chrome.

          `min-h` because the line can legitimately be empty: a draft with no
          estimate and nothing revealed has nothing to put here, and without a
          reserved height those cards would be shorter than the priced ones.

          A `div` and not a `p`: the note and the estimate both turn into a
          `<form>` when clicked, and a form inside a paragraph is invalid HTML —
          the parser closes the `p` at the form and React logs a nesting warning
          that TC-F10's console check would fail on. */}
      <div className="flex min-h-[1.5rem] flex-wrap items-center gap-x-1.5 text-[0.8125rem] text-muted-foreground">
        <PayingSideSelect
          tripId={tripId}
          expenseId={expense.id}
          description={expense.description}
          value={paidBy}
          members={members}
          disabled={!canManage}
        />

        {/* On a draft this is the only number the card has, so it leads. On a
            priced card it is not shown at all: the estimate has done its job,
            and `plannedCents` stops counting it for the same reason. */}
        {!priced && (
          <EstimateChip
            tripId={tripId}
            expenseId={expense.id}
            description={expense.description}
            estimatedCents={expense.estimated_cents}
            currency={currency}
            disabled={!canManage}
            className={cn(expense.estimated_cents === null && !revealed && REVEAL)}
          />
        )}

        {settled &&
          (canManage ? (
            <button
              type="button"
              onClick={() => setEditing(true)}
              data-testid="expense-split"
              aria-label={`Change how ${expense.description} is shared`}
              className="cursor-pointer truncate rounded underline decoration-dotted underline-offset-2 hover:text-foreground"
            >
              {splitText}
            </button>
          ) : (
            <span data-testid="expense-split" className="truncate">
              {splitText}
            </span>
          ))}

        {/* **What this one cost as a fraction of its category**, which is the
            one fact on this card you cannot work out by reading the card.
            Everything else here is either printed elsewhere or arithmetic on
            two numbers already in front of you; this needs the whole band.

            Hidden when it would say 100%: the only row in a category is the
            category, and saying so is a sentence that carries nothing. */}
        {share !== null && (
          <>
            <Dot />
            <span data-testid="expense-share" className="tabular shrink-0">
              {share}% of {categoryName}
            </span>
          </>
        )}

        {/* The Activity is the join point the whole data model turns on (see
            CLAUDE.md), and until the plan table nothing on screen showed it. */}
        {activityTitle && (
          <>
            <Dot />
            <span
              data-testid="expense-activity"
              className="flex min-w-0 items-center gap-1"
            >
              <MapPin className="size-3 shrink-0" aria-hidden />
              <span className="truncate">{activityTitle}</span>
            </span>
          </>
        )}

        {/* The separator hides with the chip it separates. Left outside, a
            stray "·" sat at the end of the meta line on every card whose note
            was empty — punctuation pointing at nothing. */}
        {(expense.note || canManage) && (
          <span
            className={cn(
              "flex min-w-0 items-center gap-x-1.5",
              !expense.note && !revealed && REVEAL,
            )}
          >
            <Dot />
            <NoteChip
              tripId={tripId}
              expenseId={expense.id}
              description={expense.description}
              note={expense.note}
              disabled={!canManage}
            />
          </span>
        )}

        {/* The working, and the way to refile — both at the quiet end of the
            quiet line.

            **The category picker is revealed rather than pinned, because the
            band it sits in already says "Food".** It is no longer information;
            it is one of two ways to *change* the category, and the other is a
            drag. Keeping it is what makes that change reachable by keyboard and
            on a phone, where dragging between two distant bands is miserable.

            The rate is revealed only while it is unset. Once there is a price
            behind a total, it is a fact about the row and facts do not hide. */}
        {canManage && (
          <span className="ml-auto flex shrink-0 items-center gap-1.5">
            <RateCells
              tripId={tripId}
              expenseId={expense.id}
              description={expense.description}
              unitCents={expense.unit_cents}
              quantity={expense.quantity}
              amountCents={expense.amount_cents}
              currency={currency}
              disabled={!canManage}
              className={cn(expense.unit_cents === null && !revealed && REVEAL)}
            />

            <span className={cn(!revealed && REVEAL)}>
              <CategorySelect
                description={expense.description}
                value={expense.category}
                sections={sections}
                disabled={!canManage}
                onChange={(category) => onCategoryChanged(expense.id, category)}
              />
            </span>
          </span>
        )}
      </div>

    </li>
  );
}

/**
 * The separator between two clauses of the meta line.
 *
 * `aria-hidden` because it is punctuation: a screen reader announcing "middle
 * dot" between every fact would make the one line worse than the three it
 * replaced.
 */
function Dot() {
  return <span aria-hidden>·</span>;
}

/**
 * The spreadsheet's "Ghi chú" column, as a chip that turns into a field.
 *
 * "Dự kiến", "thuê của home", "ăn ít thôi không ngon" — the aside every real
 * trip sheet carries beside a third of its rows and none of the rest. It is not
 * the description: the description says what the money went on and is what
 * every list and export prints, while this is allowed to be blank almost
 * everywhere without the card looking unfinished. Which is why an *empty* one
 * reveals on hover instead of standing there.
 */
function NoteChip({
  tripId,
  expenseId,
  description,
  note,
  disabled,
}: {
  tripId: string;
  expenseId: string;
  description: string;
  note: string | null;
  disabled?: boolean;
}) {
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(note ?? "");
  const [pending, startTransition] = useTransition();

  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;

    const formData = new FormData();
    formData.set("tripId", tripId);
    formData.set("expenseId", expenseId);
    formData.set("note", value);

    startTransition(async () => {
      const result = await setExpenseNote(idleState, formData);
      if (result.ok) {
        setEditing(false);
        return;
      }
      toast.error(result.fieldErrors?.note ?? result.error ?? "");
    });
  }

  if (disabled && !note) return null;

  if (editing) {
    return (
      <form onSubmit={submit}>
        <Input
          autoFocus
          value={value}
          disabled={pending}
          maxLength={500}
          onChange={(event) => setValue(event.target.value)}
          onBlur={() => setEditing(false)}
          placeholder="Note"
          aria-label={`Note for ${description}`}
          className="h-7 w-32 text-xs"
        />
      </form>
    );
  }

  return (
    <button
      type="button"
      disabled={disabled}
      onClick={() => setEditing(true)}
      data-testid="expense-note"
      className="flex min-w-0 cursor-pointer items-center gap-1 rounded hover:text-foreground disabled:cursor-default"
    >
      <StickyNote className="size-3 shrink-0" aria-hidden />
      <span className="truncate">{note || "note"}</span>
    </button>
  );
}

/**
 * What a draft is expected to cost, as a chip that turns into a field.
 *
 * The question before a trip is "roughly how much is this going to be", and
 * nothing in F6 answered it: an expense with no amount was a name and a blank.
 * An estimate lets a plan carry a number without pretending money has moved.
 *
 * **On the meta line rather than in a column of its own**, which was tried and
 * was wrong twice over: it reserved width on every row for something only
 * drafts have, and it left a labelled column standing empty over every priced
 * row.
 *
 * Kept visually quiet — a "≈" and muted text — because that difference is the
 * whole point. It counts toward nothing: not the total, not the balances, not
 * anybody's share. `inLedger`, `sharesFor` and the expense_shares_add_up
 * trigger all still key on the real amount and the paying side, and an estimate
 * that produced a share would push the trip off zero.
 *
 * Typing here sets the estimate directly, and since 2026-08-10 it is the *only*
 * way in. The rate cells used to feed this on an unpriced card — a price and a
 * count, multiplied out, landing on the estimate — and that branch was removed
 * because the same two boxes doing two different things depending on invisible
 * state is not a rule anybody can hold. A number typed into a cell is money now;
 * a guess is typed here and says "≈".
 */
function EstimateChip({
  tripId,
  expenseId,
  description,
  estimatedCents,
  currency,
  disabled,
  className,
}: {
  tripId: string;
  expenseId: string;
  description: string;
  estimatedCents: number | null;
  currency: string;
  disabled?: boolean;
  className?: string;
}) {
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(
    estimatedCents === null ? "" : String(estimatedCents / 100),
  );
  const [pending, startTransition] = useTransition();

  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;

    const formData = new FormData();
    formData.set("tripId", tripId);
    formData.set("expenseId", expenseId);
    formData.set("estimate", value);

    startTransition(async () => {
      const result = await setExpenseEstimate(idleState, formData);
      if (result.ok) {
        setEditing(false);
        return;
      }
      toast.error(result.fieldErrors?.estimate ?? result.error ?? "");
    });
  }

  if (disabled && estimatedCents === null) return null;

  if (editing) {
    return (
      <form onSubmit={submit}>
        <Input
          autoFocus
          value={value}
          disabled={pending}
          onChange={(event) => setValue(event.target.value)}
          onBlur={() => setEditing(false)}
          placeholder="Roughly?"
          aria-label={`Estimate for ${description}`}
          className="h-7 w-24 text-xs"
        />
      </form>
    );
  }

  return (
    <button
      type="button"
      disabled={disabled}
      onClick={() => setEditing(true)}
      data-testid="expense-estimate"
      className={cn(
        "tabular shrink-0 cursor-pointer rounded underline decoration-dotted underline-offset-2 hover:text-foreground disabled:cursor-default disabled:no-underline",
        className,
      )}
    >
      {estimatedCents === null
        ? "≈ estimate"
        : `≈ ${formatCents(estimatedCents, currency)}`}
    </button>
  );
}
