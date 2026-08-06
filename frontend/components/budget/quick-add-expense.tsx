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
import { cn } from "@/lib/utils";

/**
 * One box, one Enter, one expense (UC-22).
 *
 * The whole point of this control is that logging a cost costs nothing: type
 * "Dinner 450k", press Enter, keep going. Who paid, how it splits and which
 * category are all filled in afterwards on the row itself — nothing here asks
 * for them, because being asked five questions at the till is how a shared
 * budget stops being kept.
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
  /** Filed straight into this section when the box lives inside one. */
  category,
  label = "Add an expense",
  placeholder = "Dinner 450k",
  compact = false,
}: {
  tripId: string;
  currency: string;
  category?: string | null;
  /** Accessible name. One box per section, so it cannot be the same for all. */
  label?: string;
  placeholder?: string;
  /**
   * Sits on one row beside its category chip rather than under it.
   *
   * Used by the empty sections, which is most of them on a new trip. Same
   * control and same label — only shorter, so five unused categories cost a
   * strip rather than a screen.
   */
  compact?: boolean;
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
          // Named after its section: there is one of these boxes per category,
          // and five controls all called "Add an expense" is a strict-mode
          // violation in the specs and an unusable list in a screen reader.
          aria-label={label}
          aria-invalid={error ? true : undefined}
          className={compact ? "h-9" : "h-10"}
        />
        <Button
          type="submit"
          disabled={pending || line.trim() === ""}
          className={cn("shrink-0", compact ? "h-9 px-3" : "h-10")}
        >
          <CornerDownLeft className="size-4" aria-hidden />
          {!compact && "Add"}
          {compact && <span className="sr-only">Add</span>}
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
