import { formatCents } from "@/lib/format";
import { cn } from "@/lib/utils";

/**
 * The three numbers the budget page gets opened for, pinned above the board.
 *
 * **This arrived when the rail was cut and stayed when the rail came back, and
 * the reason is the scroll.** The 2026-08-06 rail was `sticky` *and* carried its
 * own `overflow-y-auto`, so a page that already scrolled had a second scrollbar
 * inside it and everything under that region's own fold was effectively hidden.
 * The rail beside this board is a plain column that scrolls with the page — so
 * something else has to be the thing that never leaves, and three numbers on one
 * line is the cheapest possible version of that.
 *
 * The narrow layout had already worked this out: the rail collapsed to exactly
 * such a summary line at the top of the page, with the panels behind a toggle.
 *
 * **The trip's total leads.** It used to sit fourth, behind the settlement
 * panel — the order the features were built in rather than the order the
 * questions get asked. "What is this costing us" is the question the tab is
 * named after; "what do I owe" is the personal one and sits beside it; the pot
 * is third and only appears once there is one.
 *
 * `spentCents` rather than `totalCents` for the headline, with the committed
 * figure underneath: money that has actually left somebody's pocket is the
 * plainer claim, and the difference between the two is the drafts. The
 * `budget-total` testid stays pinned to the committed number wherever it lands,
 * because that is what the specs assert a priced draft moves — it lives on the
 * spend meter below, not here.
 */
export function MoneyBar({
  className,
  spentCents,
  totalCents,
  budgetCents,
  fundRemainingCents,
  showFund,
  yourNet,
  currency,
}: {
  className?: string;
  /** Only what is really spent — the rows that are in the ledger. */
  spentCents: number;
  /** Everything logged, drafts included. */
  totalCents: number;
  budgetCents: number | null;
  fundRemainingCents: number;
  /** The pot has been used at all — an untouched fund is not worth a number. */
  showFund: boolean;
  /** The viewer's own standing, or null when they are not on the roster. */
  yourNet: number | null;
  currency: string;
}) {
  return (
    <div
      data-testid="money-summary"
      className={cn(
        "flex flex-wrap items-baseline gap-x-8 gap-y-2 rounded-xl border border-border bg-card px-4 py-3",
        // Sticky rather than a second scroll region. `top-16` clears the app
        // header; the board scrolls under it and the money never leaves.
        "lg:sticky lg:top-16 lg:z-10",
        className,
      )}
    >
      <Stat label="The trip so far">
        <span className="tabular font-display text-2xl font-semibold">
          {formatCents(spentCents, currency)}
        </span>
        <span className="text-[0.8125rem] text-muted-foreground">
          {totalCents !== spentCents && (
            <>{formatCents(totalCents, currency)} committed</>
          )}
          {totalCents === spentCents && budgetCents !== null && (
            <>of {formatCents(budgetCents, currency)}</>
          )}
        </span>
      </Stat>

      {yourNet !== null && (
        <Stat label={yourNet === 0 ? "You" : yourNet > 0 ? "You are owed" : "You owe"}>
          <span
            className={cn(
              "tabular font-display text-2xl font-semibold",
              yourNet === 0
                ? undefined
                : yourNet > 0
                  ? "rounded-md bg-status-confirmed/12 px-1.5 text-status-confirmed"
                  : "rounded-md bg-destructive/12 px-1.5 text-destructive",
            )}
          >
            {yourNet === 0 ? "Square" : formatCents(Math.abs(yourNet), currency)}
          </span>
        </Stat>
      )}

      {showFund && (
        <Stat label="Left in the pot">
          <span className="tabular font-display text-2xl font-semibold">
            {formatCents(fundRemainingCents, currency)}
          </span>
        </Stat>
      )}
    </div>
  );
}

/**
 * One figure and what it is.
 *
 * The label goes *under* the number rather than over it. A row of small grey
 * captions across the top of a page reads as chrome and gets skipped; the
 * numbers are what the eye lands on, and the caption is only needed once it has.
 */
function Stat({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div className="grid gap-0.5">
      <div className="flex flex-wrap items-baseline gap-x-2">{children}</div>
      <span className="text-xs font-medium text-muted-foreground">
        {label}
      </span>
    </div>
  );
}
