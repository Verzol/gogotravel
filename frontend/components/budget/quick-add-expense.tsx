"use client";

import { useMemo, useState, useTransition } from "react";
import { CornerDownLeft } from "lucide-react";
import { toast } from "sonner";

import { quickAddExpense } from "@/app/actions/expenses";
import { Button } from "@/components/ui/button";
import { parseExpenseLine } from "@/lib/budget/quick-add";
import { formatCents } from "@/lib/format";
import { idleState } from "@/lib/forms";
import { cn } from "@/lib/utils";

/**
 * One box, one Enter, one expense (UC-22).
 *
 * The whole point of this control is that logging a cost costs nothing: type
 * "Dinner 450k", press Enter, keep going. Who paid, what one of them cost and
 * how it splits are filled in afterwards on the row itself — nothing here asks
 * for them, because being asked five questions at the till is how a shared
 * budget stops being kept.
 *
 * There used to be one of these in every category section, so where you typed
 * was the answer to which category. With the sections gone there is one box, at
 * the top of the ledger, and the category comes from the picker beside it.
 *
 * **It grew into a full composer for part of 2026-08-10 — description, unit
 * price, quantity, total, payer, note — and was cut straight back.** The
 * arithmetic did need somewhere better than a hover-revealed pair of 28px
 * boxes, but a create form is the wrong somewhere: six fields is six decisions
 * taken at the till, and only one of them is knowable then. The numbers live on
 * the row now, as three always-visible cells (`LineCells`).
 *
 * **Nothing below this control may change height while somebody is typing
 * (2026-08-12).** The preview and the error each used to be a line *under* the
 * field, so the first keystroke pushed the filter pills, the whole board and
 * every band down by ~20px — a page that flinches at the exact moment attention
 * is on the keyboard. Both moved:
 *
 * - **The preview is a chip inside the field**, at the trailing edge. It is not
 *   decoration and could not simply be deleted: "1.500" means fifteen hundred in
 *   one country and one and a half in another, `parseAmountToCents` has to pick
 *   one, and printing the number it picked *before* anything is saved is what
 *   makes that guess safe to make. Inside the field it also sits where the eye
 *   already is, next to the digits it is interpreting.
 * - **There is no "saves as a draft" sentence at all.** A line with no amount
 *   shows *nothing*, which is how "this becomes a draft" was always meant to be
 *   said — an empty chip is the message. Explaining it in words meant the state
 *   every line passes through on its way to being typed (no amount yet) was the
 *   loudest thing on the screen.
 * - **A refusal is a toast plus the destructive ring**, the same way every other
 *   failed write on this board reports itself. Refusals here are rare — the
 *   button cannot be pressed while the box is empty — so a permanently reserved
 *   line for one would be dead space on every render.
 *
 * **Nothing moves when Enter is pressed, either (2026-08-12).** The box empties
 * on the keypress rather than on the answer, nothing is disabled while the write
 * is in the air, and there is no focus call at all — which is the point: a
 * `disabled` input is blurred by the browser, and the `focus()` that used to put
 * the caret back scrolled the page to it, so adding a cost from halfway down a
 * long board yanked the view. Not disabling it is also what lets somebody keep
 * typing through the round trip. A refusal puts the sent line back, unless
 * something newer has been typed over it.
 *
 * Submitted by hand rather than through `<form action={…}>`: React resets a
 * form once its action returns, refused or not, so the "put it back on a
 * refusal" behaviour above is not available there at all — the same reason
 * components/budget/expense-dialog.tsx submits by hand.
 */
export function QuickAddExpense({
  tripId,
  currency,
  /** Filed straight into this category, chosen by the picker beside the box. */
  category,
  label = "Add an expense",
  placeholder = "Dinner 450k",
}: {
  tripId: string;
  currency: string;
  category?: string | null;
  /** Accessible name. */
  label?: string;
  placeholder?: string;
}) {
  const [line, setLine] = useState("");
  const [error, setError] = useState<string | null>(null);
  // The pending flag is deliberately unread. Nothing here may be disabled or
  // dimmed while a line is saving: `disabled` blurs the field, the browser then
  // scrolls when focus comes back, and the page jumps under somebody who is
  // already typing the next cost. A second Enter cannot double-post either,
  // because the box empties on the first one and an empty box does not submit.
  const [, startTransition] = useTransition();

  const preview = useMemo(() => parseExpenseLine(line), [line]);
  const empty = line.trim() === "";

  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (empty) return;

    const sent = line;
    const formData = new FormData();
    formData.set("tripId", tripId);
    formData.set("line", line);
    if (category) formData.set("category", category);

    // Emptied on the keypress, not on the answer. The box is the one thing on
    // this page that must not move or wait: three costs in a row is the gesture
    // it exists for, and a field that stays full for the length of a round trip
    // is a field somebody types the next cost into the middle of. A refusal
    // puts the line back, which is the case `<form action={…}>` could not do
    // (see the note on this component).
    setLine("");
    setError(null);

    startTransition(async () => {
      const result = await quickAddExpense(idleState, formData);

      if (result.ok) {
        if (result.message) toast.success(result.message);
        return;
      }

      const message = result.fieldErrors?.line ?? result.error ?? null;
      setError(message);
      // Only if nothing has been typed since: whoever kept going is mid-line,
      // and restoring a refused one over the top of it would lose the newer.
      setLine((current) => (current === "" ? sent : current));
      if (message) toast.error(message);
    });
  }

  return (
    <form
      onSubmit={submit}
      // The field *is* the form: one shell, one focus ring, and the submit
      // control inside it rather than beside it. A separate filled "Add" button
      // sat between the box and the category picker, which read the journey out
      // of order — you type, then you file it, then you keep it.
      className={cn(
        "flex h-10 items-center gap-1.5 rounded-lg border border-input bg-transparent pr-1 pl-3 transition-colors",
        "focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/50",
        error && "border-destructive ring-3 ring-destructive/20",
      )}
    >
      <input
        value={line}
        onChange={(event) => {
          setLine(event.target.value);
          if (error) setError(null);
        }}
        placeholder={placeholder}
        // Named rather than labelled: the visible thing beside this box is a
        // category picker, not a field label, and "Add an expense" is what
        // every quick-add fixture in suite K locates it by.
        aria-label={label}
        aria-invalid={error ? true : undefined}
        data-testid="quick-add"
        // Borderless because the shell around it draws the border. `min-w-0` or
        // a long line stops the chip and the button shrinking to nothing.
        className="h-full min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-muted-foreground disabled:cursor-not-allowed md:text-sm"
      />

      {/* What the parser understood, in the field, before Enter. Absent — not
          blank, absent — when the line named no amount, because that silence is
          the whole of "this will be saved as a draft". */}
      {preview.amountCents !== null && (
        <span
          data-testid="quick-add-preview"
          className="tabular shrink-0 rounded-md bg-secondary px-1.5 py-0.5 text-xs font-medium text-secondary-foreground"
        >
          {formatCents(preview.amountCents, currency)}
        </span>
      )}

      <Button
        type="submit"
        size="icon"
        disabled={empty}
        // Icon-only: Enter is the gesture this control is named after, so the
        // button is the touch fallback for it and the glyph says which key.
        aria-label="Add"
        title="Add (Enter)"
        className="size-8 shrink-0"
      >
        <CornerDownLeft className="size-4" aria-hidden />
      </Button>

      {/* Toasts announce themselves, but only once and only if one is on
          screen; this keeps the refusal attached to the field for anybody
          reading it there. `sr-only` is absolutely positioned, so it costs no
          height — which is the entire point of this rewrite. */}
      <p role="alert" className="sr-only">
        {error ?? ""}
      </p>
    </form>
  );
}
