"use client";

import { useState, useTransition } from "react";
import { useDraggable } from "@dnd-kit/core";
import { CSS } from "@dnd-kit/utilities";
import { ChevronDown, GripVertical, MapPin, StickyNote, Trash2 } from "lucide-react";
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
import { PeopleLine, SharedBy } from "@/components/budget/expense-people";
import { ExpenseDialog } from "@/components/budget/expense-dialog";
import { AmountCell, Operator, RateCells } from "@/components/budget/line-cells";
import { UNCATEGORISED, categoryKey } from "@/lib/budget/categories";
import { PayingSideSelect } from "@/components/budget/paying-side-select";
import { inLedger } from "@/lib/budget/ledger";
import type { ExpenseWithShares, MemberWithProfile } from "@/lib/data/types";
import { FUND_ID } from "@/lib/settlement";
import { formatCents } from "@/lib/format";
import { idleState } from "@/lib/forms";
import { cn } from "@/lib/utils";

/**
 * One expense, as a spreadsheet line that opens into its own editing surface.
 *
 * **The row is the sum and nothing else (2026-08-11).** It was two always-on
 * lines — a description with a total, and under it a meta line carrying the
 * paying side, the split, the share of its category, the outing, the note, the
 * rate and the category picker, up to seven clauses strung on middle dots. Each
 * had an argument for being there and the sum of those arguments was a wall of
 * grey 13px text under every row, with the two numbers anybody had come to read
 * buried in it.
 *
 * What a line of a trip budget is: **what it was, how many, at what price, what
 * that came to.** Those four are the line, they are on it always, and three of
 * the four are editable where they sit. Everything else — who paid once
 * somebody has said, the split, the note, the outing, the category — is *about*
 * the line rather than the line, and lives one click away behind the chevron.
 *
 * **The pencil and the bin came back out on 2026-08-12**, and the rule they
 * break was the wrong rule. They are genuinely *about* the line rather than
 * part of it, but they are also the two things anybody wants to do to a row
 * that is wrong — so putting them behind the disclosure meant opening a row to
 * go looking for a control you had already decided to use. Everything else in
 * the detail is something you *read*; these two are something you *do*. They
 * sit at 24px between the sum and the chevron, visible at every width and on
 * touch, which is what tells them apart from the hover reveal this card used to
 * have.
 *
 * **The dotted leader is not decoration.** The description is left-aligned and
 * the three cells are pinned right so they line up down a whole band, which
 * leaves a stretch of nothing between them on the short descriptions that are
 * most of a real sheet. The rule is what carries the eye across it, the way a
 * menu or a paper ledger does, and it costs nothing: it *is* the slack, so the
 * description shrinks rather than stretching to fill.
 *
 * **What still overrides that, and only this**: a row nobody has put a paying
 * side on keeps its picker on the front line, in amber, because the whole board
 * gets scanned for exactly that colour and a decision hidden behind a
 * disclosure is a decision nobody makes. Answer it and it folds away with the
 * rest — an answered payer is a fact, and facts go in the detail.
 *
 * **The detail stays mounted while it is shut**, as a `hidden` class rather
 * than an unmounted branch. Playwright reads `textContent` through
 * `display: none`, so suite K's split assertions keep working untouched; only
 * the specs that *click* something in there open the row first. What it must
 * not be is the old `opacity-0` hover reveal — that is what made these cards
 * read as having hidden depth on a mouse and no depth at all on a phone.
 *
 * **The grip is the only thing that starts a drag.** Not an activation
 * distance on the whole card: this card holds three number cells and a
 * disclosure, and a card-wide drag would fight every one of them — worst on
 * touch, where it would also fight the page scroll. A handle costs one glyph
 * and removes the entire class of problem.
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
  // One disclosure, one behaviour, every width. It was a hover reveal above
  // `lg` and a separate toggle below it, which is two affordances for one job
  // and neither of them discoverable.
  const [open, setOpen] = useState(false);

  const settled = inLedger(expense);
  const priced = expense.amount_cents !== null;
  const paidBy =
    expense.paid_from === "fund" ? FUND_ID : (expense.payer_id ?? "");
  /** Nobody is on the paying side yet — the one thing that stays on the front. */
  const needsPayer = paidBy === "";

  const { attributes, listeners, setNodeRef, transform, isDragging } = useDraggable({
    id: expense.id,
    disabled: !canManage,
  });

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

  /**
   * The whole line opens the row, not just the chevron.
   *
   * A 16px glyph at the far right of a 50px line is a small target for the most
   * common thing anybody does to a row, and the card beside it looks pressable
   * and is not — which reads as a press that missed.
   *
   * **Everything on the line that does its own job with a click is exempt**, and
   * `closest` rather than a target equality test because these are composite
   * controls: a click on a Select's chevron lands on an `<svg>` inside the
   * trigger, and a click on a cell lands on the `<input>` itself. The chevron
   * button is exempt too, deliberately — it matches `button`, so this handler
   * stands aside and the button's own `onClick` does the toggle. One press, one
   * toggle, either way in.
   *
   * It sits on the line rather than the whole card so that opening a row and
   * then reaching into its detail cannot shut the thing you are reaching into.
   */
  function toggleFromLine(event: React.MouseEvent<HTMLDivElement>) {
    const target = event.target as HTMLElement | null;
    if (target?.closest("input, button, a, label, [role='combobox'], form")) return;
    setOpen((current) => !current);
  }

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
        // The border lifts on hover because the whole line is now the toggle,
        // and a target that large has to look like one before it is pressed.
        "group relative grid gap-0.5 rounded-lg border border-border bg-card px-2 py-2 transition-colors hover:border-input sm:px-3",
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

      {/* **The line itself: what, how many, at what price, what that came to.**
          Nothing else is on it, and the three numbers are the three cells — the
          thing a group trip budget was a spreadsheet for, kept editable in
          place. The rate no longer hides while it is unset: a blank cell with a
          placeholder is how somebody finds out they may type there, and hiding
          it made the two numbers most worth entering the two hardest to reach. */}
      {/* `flex-wrap`, and the numbers travel together. The cells are fixed
          widths so they line up down a band, which gives the line a floor of
          roughly 480px — wider than a phone. Below that the whole numeric
          cluster drops to a second row instead of the card growing a horizontal
          scrollbar; above it there is slack and nothing wraps, so this is one
          DOM at every width rather than a second mobile rendering. */}
      <div
        onClick={toggleFromLine}
        className="flex cursor-pointer flex-wrap items-center gap-x-1.5 gap-y-1 md:flex-nowrap"
      >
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

        {/* **A fixed column, not an elastic one (2026-08-12).** It was
            `flex-1`, so the description grew to fill and the numbers were
            pushed to the far edge — which lines the totals up down a band, and
            leaves a stretch of nothing in the middle of every short row. A
            dotted leader was tried across that gap and read as fussy.

            The column answers it instead: 18rem of basis that shrinks to
            whatever is left, so the cells start at the same x on every card in
            a band whatever the description says, and the slack collects at the
            *right* end where the row's tools float. Space around a control
            reads as room; space in the middle of a sentence reads as a hole.

            **The line is `flex-nowrap` from `md` up and wrapping below it**,
            which is the pair that makes both halves work: on a desktop the
            description shrinks and truncates so the row stays one line, and on
            a phone the numbers drop to a second line instead of the card
            growing past the viewport. The cluster is `md:shrink-0` for the same
            reason — it must hold its width where the description can give, and
            give where the description cannot. */}
        <p
          // The full text on hover, since the column truncates by design.
          title={expense.description}
          className="min-w-0 shrink basis-72 truncate text-base font-medium text-foreground"
        >
          {expense.description}
        </p>

        {/* The numbers and the controls. Two groups rather than one row of
            eight children, and the grouping is what makes the wrapping safe:
            the equation never breaks across lines, and on a narrow phone the
            controls drop below it instead of the card growing a scrollbar. */}
        <div className="flex min-w-0 flex-auto flex-wrap items-center gap-1 sm:gap-1.5 md:shrink-0">
          <span className="flex shrink-0 items-center gap-1 sm:gap-1.5">
            {/* The one clause that outranks the tidying: an unanswered paying
                side is a decision, the board is scanned for its amber, and a
                decision behind a disclosure is a decision nobody makes. Once it
                is answered it is a fact and folds into the detail. */}
            {needsPayer && (
              <PayingSideSelect
                tripId={tripId}
                expenseId={expense.id}
                description={expense.description}
                value={paidBy}
                members={members}
                disabled={!canManage}
              />
            )}

            <RateCells
              tripId={tripId}
              expenseId={expense.id}
              description={expense.description}
              unitCents={expense.unit_cents}
              quantity={expense.quantity}
              amountCents={expense.amount_cents}
              currency={currency}
              disabled={!canManage}
            />

            {/* Always, now that the total is read-only. The line is an equation
                and the `=` is what says so — it is what explains why the number
                on the right cannot be typed into and the one on the left can. */}
            <Operator>=</Operator>

            <AmountCell
              description={expense.description}
              amountCents={expense.amount_cents}
              currency={currency}
            />
          </span>

          <span className="ml-auto flex shrink-0 items-center gap-1 sm:gap-1.5">
            {/* **Edit and delete are on the line (2026-08-12), not behind the
                disclosure.** They were in the detail on the argument that they
                are *about* the line rather than the line — true, and beside the
                point: the two things anybody wants to do to a row that is wrong
                were the two that could not be seen without opening it first, so
                finding the bin meant opening a row to look for a control you
                had already decided to use. 24px, muted, between the sum and the
                chevron. Not the old hover reveal: visible at every width and on
                touch. */}
            {canManage && (
              <>
                {/* One dialog per card, two ways in: this pencil and the split
                    sentence in the detail, which drives the same open state. */}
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
                        size="icon-xs"
                        disabled={pending}
                        aria-label={`Delete ${expense.description}`}
                        className="text-muted-foreground hover:bg-destructive/15 hover:text-destructive"
                      />
                    }
                  >
                    <Trash2 className="size-3.5" aria-hidden />
                  </AlertDialogTrigger>
                  <AlertDialogContent>
                    <AlertDialogHeader>
                      <AlertDialogTitle>
                        Delete &ldquo;{expense.description}&rdquo;?
                      </AlertDialogTitle>
                      <AlertDialogDescription>
                        It comes off everyone&rsquo;s balance, not just yours,
                        and there is no undo.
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
              </>
            )}

            {/* The chevron carries the count of what is behind it, so a row
                with a note reads differently from a row without one before it
                is opened — otherwise "click to see the note if there is one" is
                a coin toss. */}
            <button
              type="button"
              onClick={() => setOpen((current) => !current)}
              aria-expanded={open}
              data-testid="expense-toggle"
              aria-label={`Details for ${expense.description}`}
              className="-mr-1 flex shrink-0 cursor-pointer items-center gap-0.5 rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            >
              {expense.note && (
                <StickyNote className="size-3.5 text-status-maybe" aria-hidden />
              )}
              <ChevronDown
                aria-hidden
                className={cn("size-4 transition-transform", open && "rotate-180")}
              />
            </button>
          </span>
        </div>
      </div>

      {/* Everything *about* the line, one click down. No date among it: the
          board is cut by category now, and a date nobody chose to see is the
          thing this screen dropped on purpose.

          **`hidden` as a class, not the attribute.** A `flex` utility beats the
          user-agent's `[hidden] { display: none }` and the panel would never
          shut. Either way it stays mounted, which is what keeps suite K's
          `toContainText` assertions on the split working through a closed row.

          A `div` and not a `p`: the note and the estimate both turn into a
          `<form>` when clicked, and a form inside a paragraph is invalid HTML —
          the parser closes the `p` at the form and React logs a nesting warning
          that TC-F10's console check would fail on. */}
      <div
        data-testid="expense-detail"
        className={cn(
          "mt-1.5 gap-1 border-t border-border pt-1.5 text-[0.8125rem] text-muted-foreground",
          open ? "grid" : "hidden",
        )}
      >
        {/* **Who paid, and who is carrying it — the two lines the spreadsheet
            this replaces has never had.** They lead the detail and they are
            labelled, because everything below them is chrome and these two are
            the product. It was one wrapped line of dot-separated fragments in
            which the payer was a grey pill and the split was 13px underlined
            grey, sandwiched between a category chip and a note — the two facts
            worth opening a row for, printed as the least of it.

            **Every fact in here is a label at one edge and its answer at the
            other (2026-08-12), and the two loose chips that used to trail the
            block are rows like the rest.** The category picker and the share of
            the band sat on their own wrapped line under the labelled ones, so
            the detail read as a small table with two orphans stuck to the
            bottom-left of it. */}
        {/* Only once the question is answered — while it is not, the picker is
            on the front line in amber and rendering it here as well would put
            two controls with one `data-testid` in one row, which is a strict
            mode violation in every spec that reaches for it. */}
        {!needsPayer && (
          <PeopleLine label="Paid by">
            <PayingSideSelect
              tripId={tripId}
              expenseId={expense.id}
              description={expense.description}
              value={paidBy}
              members={members}
              disabled={!canManage}
            />
          </PeopleLine>
        )}

        {settled && (
          <SharedBy
            expense={expense}
            members={members}
            currency={currency}
            viewerId={viewerId}
            onEdit={canManage ? () => setEditing(true) : undefined}
          />
        )}

        {canManage && (
          <PeopleLine label="Category">
            <CategorySelect
              description={expense.description}
              value={expense.category}
              sections={sections}
              disabled={!canManage}
              onChange={(category) => onCategoryChanged(expense.id, category)}
            />
          </PeopleLine>
        )}

        {/* **What this one cost as a fraction of its category**, which is the
            one fact on this card you cannot work out by reading the card.
            Everything else here is either printed elsewhere or arithmetic on
            two numbers already in front of you; this needs the whole band.

            Absent when it would say 100%: the only row in a category is the
            category, and saying so is a sentence that carries nothing. */}
        {share !== null && (
          <PeopleLine label={`Share of ${categoryName}`}>
            <span data-testid="expense-share" className="tabular">
              {share}%
            </span>
          </PeopleLine>
        )}

        {/* The Activity is the join point the whole data model turns on (see
            CLAUDE.md), and until the plan table nothing on screen showed it. */}
        {activityTitle && (
          <PeopleLine label="Outing">
            <span
              data-testid="expense-activity"
              className="flex min-w-0 items-center gap-1"
            >
              <MapPin className="size-3 shrink-0" aria-hidden />
              <span className="truncate">{activityTitle}</span>
            </span>
          </PeopleLine>
        )}

        {/* **The estimate stays, and it is the last row rather than the second
            (2026-08-12).** It is the only input anywhere for `estimated_cents`,
            which is the only thing `plannedCents` counts, which is the only
            thing behind the per-head forecast on the spend meter (F6 AC4, and
            TC-K21 drives it through this chip) — so removing it would take a
            feature out, not a decoration. What it was not is a fact worth
            ranking above who paid: it only exists on a row nobody has priced,
            and it counts toward nothing the moment somebody does. */}
        {!priced && (
          <PeopleLine label="Estimate">
            <EstimateChip
              tripId={tripId}
              expenseId={expense.id}
              description={expense.description}
              estimatedCents={expense.estimated_cents}
              currency={currency}
              disabled={!canManage}
            />
          </PeopleLine>
        )}

        {/* **A note that exists is a box across the full width; one that does
            not is a row like any other (2026-08-12).** The two states are not
            the same object: a sentence somebody wrote — "ăn ít thôi không
            ngon" — is content and wants the width and as many lines as it
            takes, while "Add a note" is a control and wants no more room than
            the other controls. Giving the empty state a box would put a large
            empty panel under every row on the board, which is the version of
            this that reads worst. */}
        {expense.note ? (
          <NoteChip
            box
            tripId={tripId}
            expenseId={expense.id}
            description={expense.description}
            note={expense.note}
            disabled={!canManage}
          />
        ) : (
          canManage && (
            <PeopleLine label="Note">
              <NoteChip
                tripId={tripId}
                expenseId={expense.id}
                description={expense.description}
                note={null}
                disabled={!canManage}
              />
            </PeopleLine>
          )
        )}
      </div>
    </li>
  );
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
  box,
}: {
  tripId: string;
  expenseId: string;
  description: string;
  note: string | null;
  disabled?: boolean;
  /** A note that exists takes the full width and wraps; the invitation does not. */
  box?: boolean;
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
      <form onSubmit={submit} className={cn(box && "w-full")}>
        <Input
          autoFocus
          value={value}
          disabled={pending}
          maxLength={500}
          onChange={(event) => setValue(event.target.value)}
          onBlur={() => setEditing(false)}
          placeholder="Note"
          aria-label={`Note for ${description}`}
          className={cn("h-7 text-xs", box ? "w-full" : "w-32")}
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
      className={cn(
        "flex min-w-0 cursor-pointer gap-1.5 rounded hover:text-foreground disabled:cursor-default",
        box
          ? // The written note, as content: full width, its own quiet surface,
            // and wrapping rather than truncating. A sentence cut off at
            // whatever width was left over showed least of exactly the note
            // that had most to say.
            "mt-1 w-full items-start rounded-md bg-muted/40 px-2.5 py-2 text-left text-foreground"
          : "items-center",
      )}
    >
      <StickyNote
        className={cn("size-3 shrink-0", box && "mt-0.5 text-muted-foreground")}
        aria-hidden
      />
      {/* An empty one has to invite rather than merely name itself: "Note ·
          note" was the label twice and an instruction never. */}
      <span className={cn(box ? "whitespace-pre-wrap" : "truncate", !note && "italic")}>
        {note || "Add a note"}
      </span>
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
