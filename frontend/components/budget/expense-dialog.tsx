"use client";

import { useState, useTransition } from "react";
import { Pencil, Plus } from "lucide-react";
import { toast } from "sonner";

import { createExpense, updateExpense } from "@/app/actions/expenses";
import { DateField } from "@/components/shared/date-field";
import { Field, FormError } from "@/components/shared/field";
import { SelectInput } from "@/components/shared/select-input";
import { SubmitButton } from "@/components/shared/submit-button";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { displayNameOf } from "@/lib/auth/display";
import { STARTER_CATEGORIES } from "@/lib/budget/categories";
import type { ExpenseWithShares, MemberWithProfile } from "@/lib/data/types";
import { formatCents, parseAmountToCents } from "@/lib/format";
import { FUND_ID } from "@/lib/settlement";
import { idleState, type FormState } from "@/lib/forms";
import { cn } from "@/lib/utils";

type SplitType = "equal" | "subset" | "custom";

/**
 * What the split control offers — exactly the three values the column has.
 *
 * There used to be a fourth option, "Everyone except…", which was stored as a
 * subset computed by inverting its picker. It existed for a real reason: the
 * commonest split is everyone minus the one person who did not eat, and ticking
 * six boxes to say that is why people stop bothering. But it was not a fourth
 * kind of split, and offering it as one meant a first-time reader had to compare
 * four sentences to make one choice — on the screen whose whole complaint was
 * that splitting is hard to understand.
 *
 * The cheaper fix is below: the subset list starts fully ticked. "Leave out
 * Khoa" is then one tap in the same control, and there is nothing extra to read.
 */
const SPLIT_LABELS: Record<SplitType, string> = {
  equal: "Equally, between everyone coming",
  subset: "Between some people",
  custom: "Custom amounts",
};

/**
 * Log or change an expense.
 *
 * One dialog for both, because the fields are identical and the only thing
 * that differs is which action it posts to — two components would be the same
 * form twice, and the split control is the fiddly part.
 *
 * The split is chosen here but computed on the server: the form posts *who* is
 * in the split, never how much each of them owes (except in custom, where the
 * amounts are the whole point and the server re-checks that they add up). A
 * client that could name the shares could put the whole bill on one person.
 */
export function ExpenseDialog({
  tripId,
  members,
  activities,
  currency,
  viewerId,
  expense,
  open: controlledOpen,
  onOpenChange: controlledOnOpenChange,
}: {
  tripId: string;
  members: MemberWithProfile[];
  /** The timeline, so a cost can say which outing it belongs to. */
  activities: { id: string; title: string }[];
  currency: string;
  /** Whoever is logging this. The payer defaults to them, not to the roster. */
  viewerId: string;
  expense?: ExpenseWithShares;
  /**
   * Driven from outside, so a second control can open the same dialog.
   *
   * ExpenseRow needs two doors into this — the pencil, and the "change" beside
   * the split line, because a reader looking for where splits live has no
   * reason to try a pencil. Two *instances* was the obvious way and the wrong
   * one: this component is the heaviest client thing on a row, and doubling it
   * pushed hydration late enough that TC-K08 started typing into an input whose
   * submit handler was not attached yet — a fill that lands, does nothing, and
   * fails fifteen seconds later at an assertion about a total (CLAUDE.md's
   * not-yet-hydrated click, in its typing form).
   */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}) {
  const editing = expense !== undefined;
  const [selfOpen, setSelfOpen] = useState(false);
  const open = controlledOpen ?? selfOpen;
  const setOpen = controlledOnOpenChange ?? setSelfOpen;
  const [pending, startTransition] = useTransition();
  const [state, setState] = useState<FormState>(idleState);

  // Every field is controlled and the submit is manual, and neither is a style
  // choice. A `<form action={…}>` is reset by React once the action returns —
  // including when it was *refused*, so you are told the shares are ten short
  // and watch the amount you typed disappear as you read it. Controlling the
  // fields is not enough on its own: the reset lands after these state updates
  // flush, and React re-syncs a controlled `<input>` afterwards but not every
  // control — the Split field, then a native `<select>` whose `value` prop had
  // not changed, committed nothing and ended up reading "Equally between
  // everyone" over the custom amounts it was still showing. Split is a Base UI
  // picker now and no longer a form control the browser resets, but the reason
  // to submit by hand is unchanged: no reset at all is the only version of this
  // with nothing to get wrong.
  const [description, setDescription] = useState(expense?.description ?? "");
  const [amount, setAmount] = useState(
    expense?.amount_cents != null ? (expense.amount_cents / 100).toString() : "",
  );
  const [spentOn, setSpentOn] = useState(expense?.spent_on ?? "");
  const [category, setCategory] = useState(expense?.category ?? "");
  // Editing shows whatever the row says, including "nobody yet". Creating
  // defaults to you: logging what somebody else paid is a real case but the
  // rarer one, and defaulting to the first name on the roster silently files
  // your own expense under the organizer.
  const [paidBy, setPaidBy] = useState(
    expense
      ? expense.paid_from === "fund"
        ? FUND_ID
        : (expense.payer_id ?? "")
      : viewerId,
  );
  const [splitMode, setSplitMode] = useState<SplitType>(
    (expense?.split_type as SplitType) ?? "equal",
  );
  const [activityId, setActivityId] = useState(expense?.activity_id ?? "");
  /**
   * Who is in the split, pre-ticked.
   *
   * It used to start from the whole roster, which read as "everybody" but was
   * not what an unqualified equal split means — the server leaves out anyone
   * who has said they are not coming. Two defaults for one concept, and the
   * disagreement only showed up as a member being charged for a trip they had
   * already declined. Seeding from the same rule the server uses makes the
   * ticked list a preview of the default rather than a second opinion about it.
   */
  const [selected, setSelected] = useState<string[]>(
    expense
      ? expense.shares.map((s) => s.user_id)
      : members.filter((m) => m.attendance !== "no").map((m) => m.user_id),
  );
  const [custom, setCustom] = useState<Record<string, string>>(() =>
    Object.fromEntries(
      (expense?.shares ?? []).map((s) => [s.user_id, (s.amount_cents / 100).toString()]),
    ),
  );

  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();

    // Built from state rather than read off the form: the fields are all
    // controlled, so state is the truth, and this keeps the two from drifting.
    const formData = new FormData();
    formData.set("tripId", tripId);
    if (editing) formData.set("expenseId", expense.id);
    formData.set("description", description);
    formData.set("amount", amount);
    formData.set("spentOn", spentOn);
    formData.set("paidBy", paidBy);
    formData.set("category", category);
    formData.set("activityId", activityId);
    formData.set("splitType", splitMode);
    // "Equally" posts NO participant list, on purpose.
    //
    // It used to send every member id, which read on the server as a subset
    // chosen by hand — and a hand-picked subset outranks attendance, because
    // naming somebody explicitly is an answer about them. So a member who had
    // said they were not coming was charged for dinner anyway, and the split
    // looked correct until you counted who was in it. An absent list is what
    // "equally" actually means: let the server work out who is sharing, from
    // the roster it is already reading.
    if (splitMode === "subset") {
      formData.set("participants", selected.join(","));
    }
    formData.set("customShares", JSON.stringify(custom));

    startTransition(async () => {
      const result = await (editing ? updateExpense : createExpense)(idleState, formData);
      setState(result);
      if (result.ok) {
        if (result.message) toast.success(result.message);
        setOpen(false);
      }
    });
  }

  function onOpenChange(next: boolean) {
    if (next) setState(idleState);
    setOpen(next);
  }

  /** Everyone the default split would cover — the roster minus the "no"s. */
  const shareable = members.filter((member) => member.attendance !== "no").length;

  /**
   * How far the typed shares are from the amount, while they are being typed.
   *
   * The server already names the difference when it refuses, and that stays —
   * it is the only check that binds. But being told you are thirty short after
   * pressing Save is a round trip to learn something arithmetic could have said
   * while it was happening, and the same live-preview idea is what makes the
   * quick-add box safe to guess in. Null whenever there is no amount to measure
   * against, which is a draft and not an error.
   */
  const amountCents = amount.trim() === "" ? null : parseAmountToCents(amount);
  const customTotal = Object.values(custom).reduce((total, raw) => {
    const cents = parseAmountToCents(raw);
    return cents === null || cents < 0 ? total : total + cents;
  }, 0);
  const remaining = amountCents === null ? null : amountCents - customTotal;

  function toggle(userId: string) {
    setSelected((current) =>
      current.includes(userId)
        ? current.filter((id) => id !== userId)
        : [...current, userId],
    );
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger
        render={
          editing ? (
            // 24px to match the bin beside it: both sit on the row's front
            // line now, where they share the width with three number cells and
            // a chevron.
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              aria-label={`Edit ${expense.description}`}
              className="text-muted-foreground hover:text-foreground"
            />
          ) : (
            // Quiet, and beside the quick-add box rather than above it. The
            // primary gesture on this screen is typing a line and pressing
            // Enter; a filled button next to that field competed with it for
            // the same job and won on colour alone.
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-10 text-muted-foreground"
            />
          )
        }
      >
        {editing ? (
          <Pencil className="size-3.5" aria-hidden />
        ) : (
          <>
            <Plus className="size-4" aria-hidden />
            Add an expense
          </>
        )}
      </DialogTrigger>

      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{editing ? "Edit expense" : "Add an expense"}</DialogTitle>
          <DialogDescription>
            Everything is counted in {currency}. Who paid and who owes are
            separate questions — one person often pays for the table.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={submit} className="grid gap-4">
          <FormError>{state.error}</FormError>

          <Field name="description" label="What for" error={state.fieldErrors?.description} required>
            <Input
              id="description"
              name="description"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Dinner at Bún Bò Huế"
              required
            />
          </Field>

          <div className="grid grid-cols-2 gap-3">
            {/* Not required. An expense somebody has flagged but not priced is
                a draft — it counts toward the trip total and stays out of the
                balances until there is a number and a paying side. */}
            <Field
              name="amount"
              label={`Amount (${currency})`}
              error={state.fieldErrors?.amount}
              hint="Leave blank if you don't know yet"
            >
              <Input
                id="amount"
                name="amount"
                inputMode="decimal"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder="0.00"
              />
            </Field>

            <Field name="spentOn" label="When">
              <DateField
                id="spentOn"
                name="spentOn"
                label="date spent"
                value={spentOn}
                onChange={setSpentOn}
              />
            </Field>
          </div>

          <Field name="paidBy" label="Who paid" error={state.fieldErrors?.paidBy} required>
            <SelectInput
              id="paidBy"
              name="paidBy"
              value={paidBy}
              onValueChange={setPaidBy}
              options={[
                { value: "", label: "Nobody yet — decide later" },
                // "The pot" is what every other surface calls it; the two
                // pickers were the last places saying "fund" out loud.
                { value: FUND_ID, label: "The pot" },
                ...members.map((member) => ({
                  value: member.user_id,
                  label: displayNameOf(member.user),
                })),
              ]}
            />
          </Field>

          <Field
            name="category"
            label="Category"
            error={state.fieldErrors?.category}
            hint="Anything you like — a new name makes a new section"
          >
            {/* A datalist rather than a select: the starter set is a suggestion,
                and inventing one has to cost no more than typing it. */}
            <Input
              id="category"
              name="category"
              list="expense-categories"
              maxLength={40}
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              placeholder="Food"
            />
            <datalist id="expense-categories">
              {STARTER_CATEGORIES.map((name) => (
                <option key={name} value={name} />
              ))}
            </datalist>
          </Field>

          {/* The Activity is the join point the data model is built around
              (CLAUDE.md): Activity → Day, → Place, → Expense, → Vote. The
              column, its index and its ON DELETE SET NULL have existed since
              20260804090000 and create_expense has always taken it — this
              field is the first thing that ever set it. Deleting the activity
              keeps the expense; that is the foreign key's promise, not this
              form's. */}
          {activities.length > 0 && (
            <Field
              name="activityId"
              label="Part of"
              hint="Optional — ties this cost to something on the timeline"
            >
              <SelectInput
                id="activityId"
                name="activityId"
                value={activityId}
                onValueChange={setActivityId}
                options={[
                  { value: "", label: "Nothing in particular" },
                  ...activities.map((activity) => ({
                    value: activity.id,
                    label: activity.title,
                  })),
                ]}
              />
            </Field>
          )}

          <Field name="splitType" label="Split" required>
            <SelectInput
              id="splitType"
              name="splitType"
              value={splitMode}
              onValueChange={(value) => setSplitMode(value as SplitType)}
              options={(Object.keys(SPLIT_LABELS) as SplitType[]).map((type) => ({
                value: type,
                label: SPLIT_LABELS[type],
              }))}
            />
          </Field>

          {/* What "equally" is about to mean, said before it happens rather
              than discovered on the row afterwards. */}
          {splitMode === "equal" && (
            <p className="text-xs text-muted-foreground" data-testid="split-preview">
              {amountCents === null || shareable === 0 ? (
                <>Between the {shareable} people coming.</>
              ) : (
                <>
                  Between the {shareable} people coming —{" "}
                  <span className="tabular font-medium text-foreground">
                    {formatCents(Math.floor(amountCents / shareable), currency)}
                  </span>{" "}
                  each.
                </>
              )}
            </p>
          )}

          {splitMode === "subset" && (
            <fieldset className="grid gap-2">
              <legend className="pb-2 text-sm font-medium">
                Split between
                {/* The list arrives fully ticked, so the gesture is untick the
                    one person who was not there — see SPLIT_LABELS. */}
                <span className="ml-1.5 font-normal text-muted-foreground">
                  untick anyone who was not in on it
                </span>
              </legend>
              {members.map((member) => {
                const notComing = member.attendance === "no";
                return (
                  <label
                    key={member.user_id}
                    className="flex cursor-pointer items-center gap-2 text-sm"
                  >
                    <input
                      type="checkbox"
                      className="cursor-pointer"
                      checked={selected.includes(member.user_id)}
                      onChange={() => toggle(member.user_id)}
                    />
                    {displayNameOf(member.user)}
                    {/* Shown but unticked, rather than left out of the list.
                        Somebody who dropped out can still owe for a deposit,
                        and an absence with no explanation reads as a bug. */}
                    {notComing && (
                      <span className="text-xs text-muted-foreground">not coming</span>
                    )}
                  </label>
                );
              })}
              {state.fieldErrors?.participants && (
                <p className="text-xs text-destructive">{state.fieldErrors.participants}</p>
              )}
            </fieldset>
          )}

          {splitMode === "custom" && (
            <fieldset className="grid gap-2">
              <legend className="flex flex-wrap items-baseline justify-between gap-x-2 pb-2 text-sm font-medium">
                Who owes what
                {remaining !== null && (
                  <span
                    data-testid="custom-remaining"
                    className={cn(
                      "tabular text-xs font-normal",
                      remaining === 0 ? "text-status-confirmed" : "text-muted-foreground",
                    )}
                  >
                    {remaining === 0
                      ? "adds up"
                      : remaining > 0
                        ? `${formatCents(remaining, currency)} left to account for`
                        : `${formatCents(-remaining, currency)} over`}
                  </span>
                )}
              </legend>
              {members.map((member) => (
                <label
                  key={member.user_id}
                  className="flex items-center justify-between gap-3 text-sm"
                >
                  <span className="min-w-0 truncate">{displayNameOf(member.user)}</span>
                  <Input
                    inputMode="decimal"
                    className="h-8 w-28"
                    placeholder="0.00"
                    value={custom[member.user_id] ?? ""}
                    onChange={(e) =>
                      setCustom((c) => ({ ...c, [member.user_id]: e.target.value }))
                    }
                  />
                </label>
              ))}
              {/* The server names the difference rather than saying "invalid",
                  because someone 30 cents out wants to know by how much. The
                  line above says the same thing while it is still being typed;
                  this one is what binds, and it is the only one that checks a
                  number the browser could have lied about. */}
              {state.fieldErrors?.customShares && (
                <p className="text-xs text-destructive">{state.fieldErrors.customShares}</p>
              )}
            </fieldset>
          )}

          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <SubmitButton pending={pending} pendingLabel="Saving">
              {editing ? "Save changes" : "Add expense"}
            </SubmitButton>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
