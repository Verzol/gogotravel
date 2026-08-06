"use client";

import { useRef, useState, useTransition } from "react";
import { useDraggable } from "@dnd-kit/core";
import { GripVertical, MapPin, Trash2 } from "lucide-react";
import { toast } from "sonner";

import {
  deleteExpense,
  setExpenseAmount,
  setExpenseEstimate,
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
import { ExpenseDialog } from "@/components/budget/expense-dialog";
import { PayingSideSelect } from "@/components/budget/paying-side-select";
import { displayNameOf } from "@/lib/auth/display";
import { inLedger } from "@/lib/budget/ledger";
import type { ExpenseWithShares, MemberWithProfile } from "@/lib/data/types";
import { FUND_ID } from "@/lib/settlement";
import { formatCents, formatShortDate } from "@/lib/format";
import { idleState } from "@/lib/forms";
import { cn } from "@/lib/utils";

/**
 * One expense, as a card that can be picked up and dropped in a category.
 *
 * The card is the editing surface, not a summary of one. A row arrives from
 * quick-add with two blanks in it — no amount, nobody on the paying side — and
 * both are filled in here, in place, without opening anything. That is the
 * whole difference from the dialog-first version this replaces: the dialog
 * still exists for uneven splits and dates, but nothing routine needs it.
 *
 * Edit and delete only appear for whoever `app/actions/expenses.ts` will
 * actually allow. A control that is shown and then refused is worse than one
 * that was never there.
 */
export function ExpenseRow({
  tripId,
  expense,
  members,
  activities,
  currency,
  viewerId,
  canManage,
}: {
  tripId: string;
  expense: ExpenseWithShares;
  members: MemberWithProfile[];
  /** The timeline, so this row can name and change the outing it belongs to. */
  activities: { id: string; title: string }[];
  currency: string;
  viewerId: string;
  canManage: boolean;
}) {
  const [pending, startTransition] = useTransition();
  const [confirming, setConfirming] = useState(false);

  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({
    id: expense.id,
    disabled: !canManage,
  });

  const settled = inLedger(expense);
  const paidBy =
    expense.paid_from === "fund" ? FUND_ID : (expense.payer_id ?? "");

  /**
   * What the split is, and what it costs *you* — both readable without opening
   * anything.
   *
   * "5 ways" was ambiguous in the one way that matters: it did not say whether
   * five was everybody. A person checking they had not been billed for a dinner
   * they skipped had to open the expense to find out, which is the single most
   * cited complaint about this class of app. "3 of 5" cannot be misread, and
   * the viewer's own share answers the question they actually came with.
   */
  const yourShare = expense.shares.find((share) => share.user_id === viewerId);

  const activityTitle = expense.activity_id
    ? activities.find((activity) => activity.id === expense.activity_id)?.title
    : undefined;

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
      data-testid="expense-row"
      data-draft={settled ? undefined : "true"}
      className={cn(
        "flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border bg-card px-2 py-2",
        settled ? "border-border" : "border-dashed border-border",
        isDragging && "opacity-40",
      )}
    >
      {canManage && (
        <button
          type="button"
          {...attributes}
          {...listeners}
          aria-label={`Move ${expense.description} to another category`}
          className="shrink-0 cursor-grab touch-none rounded p-0.5 text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring active:cursor-grabbing"
        >
          <GripVertical className="size-4" aria-hidden />
        </button>
      )}

      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium">{expense.description}</p>
        <p className="text-xs text-muted-foreground">
          {expense.paid_from === "fund"
            ? "From the fund"
            : expense.payer
              ? `${displayNameOf(expense.payer)} paid`
              : "Nobody assigned yet"}
          {settled ? ` · split ${expense.shares.length} of ${members.length}` : ""}
          {settled && yourShare
            ? ` · you ${formatCents(yourShare.amount_cents, currency)}`
            : ""}
          {expense.spent_on ? ` · ${formatShortDate(expense.spent_on)}` : ""}
        </p>
        {/* The Activity is the join point the whole data model turns on (see
            CLAUDE.md), and until now nothing on screen ever showed it. One
            chip: what this cost belongs to on the timeline. */}
        {activityTitle && (
          <p
            data-testid="expense-activity"
            className="mt-0.5 flex items-center gap-1 text-xs text-muted-foreground"
          >
            <MapPin className="size-3 shrink-0" aria-hidden />
            <span className="truncate">{activityTitle}</span>
          </p>
        )}
      </div>

      {expense.amount_cents === null ? (
        <AmountBlank
          tripId={tripId}
          expenseId={expense.id}
          description={expense.description}
          disabled={!canManage}
        />
      ) : (
        <span className="tabular text-sm font-medium">
          {formatCents(expense.amount_cents, currency)}
        </span>
      )}

      {/* Only on a draft. Once a real amount is known the estimate has done its
          job, and printing both invites the reader to work out which one the
          totals used. */}
      {expense.amount_cents === null && (
        <EstimateChip
          tripId={tripId}
          expenseId={expense.id}
          description={expense.description}
          estimatedCents={expense.estimated_cents}
          currency={currency}
          disabled={!canManage}
        />
      )}

      <PayingSideSelect
        tripId={tripId}
        expenseId={expense.id}
        description={expense.description}
        value={paidBy}
        members={members}
        disabled={!canManage}
      />

      {canManage && (
        <span className="flex items-center gap-0.5">
          <ExpenseDialog
            tripId={tripId}
            members={members}
            activities={activities}
            currency={currency}
            viewerId={viewerId}
            expense={expense}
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
    </li>
  );
}

/**
 * What a draft is expected to cost, as a chip that turns into a field.
 *
 * The question before a trip is "roughly how much is this going to be", and
 * nothing in F6 answered it: an expense with no amount was a name and a blank.
 * An estimate lets a plan carry a number without pretending money has moved.
 *
 * Kept visually quiet — a "≈" and muted text — because that difference is the
 * whole point. It counts toward nothing: not the total, not the balances, not
 * anybody's share. `inLedger`, `sharesFor` and the expense_shares_add_up
 * trigger all still key on the real amount and the paying side, and an estimate
 * that produced a share would push the trip off zero.
 */
function EstimateChip({
  tripId,
  expenseId,
  description,
  estimatedCents,
  currency,
  disabled,
}: {
  tripId: string;
  expenseId: string;
  description: string;
  estimatedCents: number | null;
  currency: string;
  disabled?: boolean;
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
      className="tabular shrink-0 cursor-pointer rounded px-1 text-xs text-muted-foreground hover:text-foreground disabled:cursor-default"
    >
      {estimatedCents === null
        ? "≈ estimate"
        : `≈ ${formatCents(estimatedCents, currency)}`}
    </button>
  );
}

/**
 * The missing number, as a box that is already in the row.
 *
 * A draft's amount is the one thing everybody comes back to fill in, so it gets
 * to be a field rather than a link to a dialog containing a field. Submitted by
 * hand for the reason recorded on expense-dialog.tsx: React empties a form once
 * its action returns, and a refused amount that wipes what was typed is the
 * exact failure that convention causes.
 */
function AmountBlank({
  tripId,
  expenseId,
  description,
  disabled,
}: {
  tripId: string;
  expenseId: string;
  description: string;
  disabled?: boolean;
}) {
  const [value, setValue] = useState("");
  const [pending, startTransition] = useTransition();
  const inputRef = useRef<HTMLInputElement>(null);

  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending || value.trim() === "") return;

    const formData = new FormData();
    formData.set("tripId", tripId);
    formData.set("expenseId", expenseId);
    formData.set("amount", value);

    startTransition(async () => {
      const result = await setExpenseAmount(idleState, formData);
      if (result.ok) {
        setValue("");
        return;
      }
      toast.error(result.fieldErrors?.amount ?? result.error ?? "");
      inputRef.current?.focus();
    });
  }

  return (
    <form onSubmit={submit}>
      <Input
        ref={inputRef}
        value={value}
        onChange={(event) => setValue(event.target.value)}
        disabled={disabled || pending}
        placeholder="How much?"
        aria-label={`Amount for ${description}`}
        data-testid="amount-blank"
        className="h-7 w-28 text-xs"
      />
    </form>
  );
}
