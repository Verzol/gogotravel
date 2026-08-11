"use client";

import { useMemo, useRef, useState, useTransition } from "react";
import { CornerDownLeft } from "lucide-react";
import { toast } from "sonner";

import { quickAddExpense } from "@/app/actions/expenses";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { parseExpenseLine } from "@/lib/budget/quick-add";
import { formatCents } from "@/lib/format";
import { idleState } from "@/lib/forms";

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
 * **The preview line is not decoration.** "1.500" means fifteen hundred in one
 * country and one and a half in another, and parseAmountToCents has to pick
 * one; printing the number it picked, before anything is saved, is what makes
 * that guess safe to make. It also shows nothing at all when the line named no
 * amount, which is how "this becomes a draft" is communicated without a word
 * of explanation.
 *
 * Submitted by hand rather than through `<form action={…}>`: React resets a
 * form once its action returns, refused or not, and a refusal that empties the
 * box while somebody is reading the error is exactly the bug that
 * components/budget/expense-dialog.tsx was rebuilt to avoid.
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
  const [pending, startTransition] = useTransition();
  const inputRef = useRef<HTMLInputElement>(null);

  const preview = useMemo(() => parseExpenseLine(line), [line]);

  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending || line.trim() === "") return;

    const formData = new FormData();
    formData.set("tripId", tripId);
    formData.set("line", line);
    if (category) formData.set("category", category);

    startTransition(async () => {
      const result = await quickAddExpense(idleState, formData);

      if (result.ok) {
        setError(null);
        setLine("");
        // Straight back to typing: the gesture this control is built around is
        // three costs in a row, not one.
        inputRef.current?.focus();
        if (result.message) toast.success(result.message);
        return;
      }

      setError(result.fieldErrors?.line ?? result.error ?? null);
    });
  }

  return (
    <form onSubmit={submit} className="grid gap-1.5">
      <div className="flex items-center gap-2">
        <Input
          ref={inputRef}
          value={line}
          onChange={(event) => setLine(event.target.value)}
          disabled={pending}
          placeholder={placeholder}
          // Named rather than labelled: the visible thing beside this box is a
          // category picker, not a field label, and "Add an expense" is what
          // every quick-add fixture in suite K locates it by.
          aria-label={label}
          aria-invalid={error ? true : undefined}
          data-testid="quick-add"
          className="h-10"
        />
        <Button
          type="submit"
          disabled={pending || line.trim() === ""}
          className="h-10 shrink-0"
        >
          <CornerDownLeft className="size-4" aria-hidden />
          Add
        </Button>
      </div>

      {error ? (
        <p role="alert" className="text-xs text-destructive">
          {error}
        </p>
      ) : (
        line.trim() !== "" && (
          <p className="text-xs text-muted-foreground" data-testid="quick-add-preview">
            {preview.amountCents === null ? (
              <>
                No amount yet — saves as a draft called{" "}
                <span className="font-medium text-foreground">
                  {preview.description || "…"}
                </span>
              </>
            ) : (
              <>
                <span className="font-medium text-foreground">
                  {preview.description || "…"}
                </span>
                {" → "}
                <span className="tabular font-medium text-foreground">
                  {formatCents(preview.amountCents, currency)}
                </span>
              </>
            )}
          </p>
        )
      )}
    </form>
  );
}
