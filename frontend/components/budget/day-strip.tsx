"use client";

import type { DaySpend } from "@/lib/data/expenses";
import { formatCents, formatShortDate } from "@/lib/format";
import { cn } from "@/lib/utils";

/**
 * What each day of the trip came to, as a row of buttons over the ledger.
 *
 * Categories answer "what on" and nothing answered "when" — yet the question
 * people ask halfway through a trip is whether today was dearer than yesterday.
 * A bar per day answers it at a glance and doubles as the filter, because
 * having noticed the expensive day the next thing anyone wants is to see it.
 *
 * The bars are scaled against the dearest day rather than against the budget:
 * this is a comparison between days, and a budget-relative scale would flatten
 * every bar on a trip that came in well under.
 *
 * Undated rows get their own bucket at the end instead of being dropped. Quick
 * add stamps today, which is right at the till and wrong the morning after, so
 * "we spent this and nobody knows which day" is a real and recoverable state.
 */
export function DayStrip({
  days,
  selected,
  onSelect,
  currency,
}: {
  days: DaySpend[];
  /** ISO date, the string "undated", or null for "all days". */
  selected: string | null;
  onSelect: (day: string | null) => void;
  currency: string;
}) {
  if (days.length < 2) return null;

  const peak = Math.max(...days.map((day) => day.cents), 1);

  return (
    <div
      role="group"
      aria-label="Spend by day"
      data-testid="day-strip"
      className="flex gap-1 overflow-x-auto pb-1"
    >
      {days.map((day) => {
        const key = day.date ?? "undated";
        const isOn = selected === key;
        return (
          <button
            key={key}
            type="button"
            aria-pressed={isOn}
            onClick={() => onSelect(isOn ? null : key)}
            data-testid="day-cell"
            data-day={key}
            className={cn(
              "grid min-w-16 shrink-0 cursor-pointer gap-1 rounded-lg border px-2 py-1.5 text-left transition-colors",
              isOn
                ? "border-primary/50 bg-primary/5"
                : "border-transparent hover:bg-muted/60",
            )}
          >
            <span className="text-[0.6875rem] text-muted-foreground">
              {day.date ? formatShortDate(day.date) : "No date"}
            </span>
            <span className="tabular text-xs font-medium">
              {formatCents(day.cents, currency)}
            </span>
            {/* Purely a comparison. The number above it is the fact; this is
                what makes ten of them readable without being read. */}
            <span aria-hidden className="h-1 overflow-hidden rounded-full bg-muted">
              <span
                className={cn(
                  "block h-full rounded-full",
                  isOn ? "bg-primary" : "bg-muted-foreground/40",
                )}
                style={{ width: `${Math.max(4, (day.cents / peak) * 100)}%` }}
              />
            </span>
          </button>
        );
      })}
    </div>
  );
}
