"use client";

import { useState } from "react";
import { ChevronDown } from "lucide-react";

import { formatCents } from "@/lib/format";
import { cn } from "@/lib/utils";

/**
 * The money, kept beside the ledger instead of above and below it.
 *
 * The screen used to be one column in the order: totals, the fund, six category
 * sections, and — right at the bottom — who owes what. The two things people
 * check most often were at opposite ends of the longest page in the product,
 * and reading either one meant losing sight of the list you were reading it
 * about.
 *
 * On a wide screen this is a sticky rail. That works because of how grid
 * handles it: with `items-start`, the rail's *grid area* is still the full
 * height of the row — as tall as the ledger — so `sticky` has the whole page to
 * travel through while only the ledger actually scrolls.
 *
 * On a narrow screen there is no room for two columns, so it collapses to a
 * summary line at the top of the page with the panels behind it. It is
 * deliberately **not** pinned there: a grid item can only stick inside its own
 * grid area, which on one column is a single short row, so a pinned bar would
 * need either a fixed overlay (and the padding fix that goes with it, in a
 * layout three other screens share) or a second copy of every panel in the DOM
 * — and a second copy of the balance list is a second set of rows for anything
 * counting them. A summary that leads the page is worth more than a bar that
 * follows it and costs that much.
 */
export function BudgetRail({
  totalCents,
  budgetCents,
  fundRemainingCents,
  showFund,
  yourNet,
  currency,
  children,
}: {
  totalCents: number;
  budgetCents: number | null;
  fundRemainingCents: number;
  /** The pot has been used at all — an untouched fund is not worth a number. */
  showFund: boolean;
  /** The viewer's own standing, or null when they are not on the roster. */
  yourNet: number | null;
  currency: string;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);

  return (
    <aside
      aria-label="Money"
      className={cn(
        "grid gap-3",
        // Second column on a wide screen, first thing on a narrow one.
        "lg:sticky lg:top-[4.5rem] lg:order-2 lg:max-h-[calc(100vh-6rem)] lg:overflow-y-auto lg:pb-2",
      )}
    >
      <button
        type="button"
        onClick={() => setOpen((current) => !current)}
        aria-expanded={open}
        data-testid="money-summary"
        className="grid cursor-pointer gap-1 rounded-xl border border-border bg-card px-3 py-2.5 text-left lg:hidden"
      >
        <span className="flex flex-wrap items-baseline gap-x-2">
          <span className="tabular font-display text-lg font-semibold">
            {formatCents(totalCents, currency)}
          </span>
          {budgetCents !== null && (
            <span className="tabular text-xs text-muted-foreground">
              of {formatCents(budgetCents, currency)}
            </span>
          )}
          <ChevronDown
            aria-hidden
            className={cn(
              "ml-auto size-4 shrink-0 text-muted-foreground transition-transform",
              open && "rotate-180",
            )}
          />
        </span>
        <span className="flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
          {showFund && (
            <span className="tabular">
              pot {formatCents(fundRemainingCents, currency)}
            </span>
          )}
          {yourNet !== null && yourNet !== 0 && (
            <span
              className={cn(
                "tabular font-medium",
                yourNet > 0 ? "text-status-confirmed" : "text-destructive",
              )}
            >
              you {yourNet > 0 ? "+" : ""}
              {formatCents(yourNet, currency)}
            </span>
          )}
          {yourNet === 0 && <span>you&rsquo;re square</span>}
          <span className="ml-auto">{open ? "Hide" : "Details"}</span>
        </span>
      </button>

      <div className={cn("grid gap-3", !open && "hidden lg:grid")}>{children}</div>
    </aside>
  );
}
