"use client";

import { useState, useTransition } from "react";
import { Pencil, Plus } from "lucide-react";
import { toast } from "sonner";

import { createExpense, updateExpense } from "@/app/actions/expenses";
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
import { FUND_ID } from "@/lib/settlement";
import { idleState, type FormState } from "@/lib/forms";

type SplitType = "equal" | "subset" | "custom";

/**
 * What the split control offers, which is one option more than the column has.
 *
 * "Everyone except" is not a fourth `split_type`: it produces exactly the same
 * shares as a subset, chosen by inverting the picker instead of ticking it. The
 * database keeps three values and needs no migration; only the gesture is new.
 * And the gesture is the point — the commonest real split is not a custom set,
 * it is everyone minus the one person who did not eat, and ticking six boxes to
 * express that is why people stop bothering.
 */
type SplitMode = SplitType | "except";

const SPLIT_LABELS: Record<SplitMode, string> = {
  equal: "Equally between everyone",
  except: "Everyone except…",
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
}: {
  tripId: string;
  members: MemberWithProfile[];
  /** The timeline, so a cost can say which outing it belongs to. */
  activities: { id: string; title: string }[];
  currency: string;
  /** Whoever is logging this. The payer defaults to them, not to the roster. */
  viewerId: string;
  expense?: ExpenseWithShares;
}) {
  const editing = expense !== undefined;
  const [open, setOpen] = useState(false);
  const [pending, startTransition] = useTransition();
  const [state, setState] = useState<FormState>(idleState);

  // Every field is controlled and the submit is manual, and neither is a style
  // choice. A `<form action={…}>` is reset by React once the action returns —
  // including when it was *refused*, so you are told the shares are ten short
  // and watch the amount you typed disappear as you read it. Controlling the
  // fields is not enough on its own: the reset lands after these state updates
  // flush, and React re-syncs a controlled `<input>` afterwards but not a
  // `<select>`, whose `value` prop has not changed and so commits nothing. The
  // Split control ends up reading "Equally between everyone" over the custom
  // amounts it is still showing. Submitting by hand means no reset at all.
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
  const [splitMode, setSplitMode] = useState<SplitMode>(
    (expense?.split_type as SplitType) ?? "equal",
  );
  const [excluded, setExcluded] = useState<string[]>([]);
  const [activityId, setActivityId] = useState(expense?.activity_id ?? "");
  const [selected, setSelected] = useState<string[]>(
    expense ? expense.shares.map((s) => s.user_id) : members.map((m) => m.user_id),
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
    // "Everyone except" is stored as a subset — see SPLIT_LABELS.
    formData.set("splitType", splitMode === "except" ? "subset" : splitMode);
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
    if (splitMode === "except") {
      // The complement, over the people who are actually coming — excluding
      // somebody is a statement about them and about nobody else, so a member
      // who already said they were not coming stays out either way.
      formData.set(
        "participants",
        shareable
          .filter((id) => !excluded.includes(id))
          .join(","),
      );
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
  const shareable = members
    .filter((member) => member.attendance !== "no")
    .map((member) => member.user_id);

  function toggleExcluded(userId: string) {
    setExcluded((current) =>
      current.includes(userId)
        ? current.filter((id) => id !== userId)
        : [...current, userId],
    );
  }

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
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label={`Edit ${expense.description}`}
              className="text-muted-foreground hover:text-foreground"
            />
          ) : (
            <Button type="button" size="sm" />
          )
        }
      >
        {editing ? (
          <Pencil className="size-4" aria-hidden />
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
              <Input
                id="spentOn"
                name="spentOn"
                type="date"
                value={spentOn}
                onChange={(e) => setSpentOn(e.target.value)}
              />
            </Field>
          </div>

          <Field name="paidBy" label="Who paid" error={state.fieldErrors?.paidBy} required>
            <SelectInput
              id="paidBy"
              name="paidBy"
              value={paidBy}
              onChange={(e) => setPaidBy(e.target.value)}
            >
              <option value="">Nobody yet — decide later</option>
              <option value={FUND_ID}>The fund</option>
              {members.map((member) => (
                <option key={member.user_id} value={member.user_id}>
                  {displayNameOf(member.user)}
                </option>
              ))}
            </SelectInput>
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
                onChange={(e) => setActivityId(e.target.value)}
              >
                <option value="">Nothing in particular</option>
                {activities.map((activity) => (
                  <option key={activity.id} value={activity.id}>
                    {activity.title}
                  </option>
                ))}
              </SelectInput>
            </Field>
          )}

          <Field name="splitType" label="Split" required>
            <SelectInput
              id="splitType"
              name="splitType"
              value={splitMode}
              onChange={(e) => setSplitMode(e.target.value as SplitMode)}
            >
              {(Object.keys(SPLIT_LABELS) as SplitMode[]).map((type) => (
                <option key={type} value={type}>
                  {SPLIT_LABELS[type]}
                </option>
              ))}
            </SelectInput>
          </Field>

          {splitMode === "except" && (
            <fieldset className="grid gap-2">
              <legend className="pb-2 text-sm font-medium">Leave out</legend>
              {members
                .filter((member) => member.attendance !== "no")
                .map((member) => (
                  <label
                    key={member.user_id}
                    className="flex cursor-pointer items-center gap-2 text-sm"
                  >
                    <input
                      type="checkbox"
                      className="cursor-pointer"
                      checked={excluded.includes(member.user_id)}
                      onChange={() => toggleExcluded(member.user_id)}
                    />
                    {displayNameOf(member.user)}
                  </label>
                ))}
              {state.fieldErrors?.participants && (
                <p className="text-xs text-destructive">{state.fieldErrors.participants}</p>
              )}
            </fieldset>
          )}

          {splitMode === "subset" && (
            <fieldset className="grid gap-2">
              <legend className="pb-2 text-sm font-medium">Split between</legend>
              {members.map((member) => (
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
                </label>
              ))}
              {state.fieldErrors?.participants && (
                <p className="text-xs text-destructive">{state.fieldErrors.participants}</p>
              )}
            </fieldset>
          )}

          {splitMode === "custom" && (
            <fieldset className="grid gap-2">
              <legend className="pb-2 text-sm font-medium">
                Who owes what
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
                  because someone 30 cents out wants to know by how much. */}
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
