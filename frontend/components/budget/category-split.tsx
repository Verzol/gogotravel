import type { CategorySpend } from "@/lib/data/expenses";
import { categoryBar } from "@/lib/budget/categories";
import { formatCents } from "@/lib/format";
import { cn } from "@/lib/utils";

/**
 * What the money went on, as one bar and a short list.
 *
 * The screen answers "how much" (the meter above) and "who" (the balances), and
 * the board answers "on what" one band at a time. This is the same rows as the
 * board, cut the same way and sorted dearest-first, so the shape of a trip's
 * spending is readable in one glance without scanning nine full-width bands in
 * an order that is fixed rather than sized.
 *
 * **The percentage is the point of this list, not a footnote on it.** Every
 * amount here is printed elsewhere; the proportion is not, which is why the
 * share carries the row's ink and the amount sits behind it.
 *
 * **A stacked bar rather than a donut.** `categorySwatch` and `categoryBar`
 * return Tailwind class strings, and a donut needs raw colour values to build a
 * conic gradient — which would mean a second palette, defined somewhere else,
 * free to drift out of step with the chips on the rows until "Food" is amber in
 * one place and something else in the other. A bar is the same six classes the
 * rest of the page already uses, in both themes, with no new tokens.
 *
 * It counts every **priced** row, drafts included, exactly like the board's band
 * headings and the committed total above it. Three figures on one card that
 * disagreed would read as a bug rather than as a distinction.
 */
export function CategorySplit({
  categories,
  currency,
  /** How many segments before the tail folds into "Other". */
  limit = 5,
}: {
  categories: CategorySpend[];
  currency: string;
  limit?: number;
}) {
  const total = categories.reduce((sum, entry) => sum + entry.cents, 0);

  // One category is not a breakdown, it is the total again with a label on it.
  // Nothing here is worth the space until there are two things to compare.
  if (categories.length < 2 || total <= 0) return null;

  const shown = categories.slice(0, limit);
  const rest = categories.slice(limit);
  const restCents = rest.reduce((sum, entry) => sum + entry.cents, 0);

  const segments = [
    ...shown.map((entry) => ({
      key: entry.key,
      label: entry.label,
      cents: entry.cents,
      // The tail is drawn neutral: "Other" is not a category anybody filed
      // anything under, so giving it one of the six would invent one.
      fill: categoryBar(entry.label),
    })),
    ...(restCents > 0
      ? [
          {
            key: "__rest__",
            label: `${rest.length} more`,
            cents: restCents,
            fill: "bg-muted-foreground/30",
          },
        ]
      : []),
  ];

  return (
    // A hairline above it, because this is where the card changes question:
    // everything higher up is "how much", everything from here down is "on
    // what". The rule is what lets the breakdown be the card's body rather than
    // its footnote without giving it a heading of its own — a second heading
    // inside a panel is how a rival card starts.
    <div
      className="grid gap-2 border-t border-border/70 pt-2.5"
      data-testid="category-split"
    >
      <div
        className="flex h-2 gap-0.5 overflow-hidden rounded-full"
        role="img"
        aria-label={`Spending by category: ${segments
          .map(
            (segment) =>
              `${segment.label} ${Math.round((segment.cents / total) * 100)}%`,
          )
          .join(", ")}`}
      >
        {segments.map((segment) => (
          <span
            key={segment.key}
            className={cn("block h-full first:rounded-l-full last:rounded-r-full", segment.fill)}
            // A floor of 1.5% so a category that cost almost nothing is still a
            // mark rather than nothing at all. The number in the list beside it
            // is the fact; this is only what makes the list readable at a
            // glance without being read.
            style={{ width: `${Math.max(1.5, (segment.cents / total) * 100)}%` }}
          />
        ))}
      </div>

      <ul className="grid gap-1" data-testid="category-legend">
        {segments.map((segment) => (
          <li
            key={segment.key}
            data-testid="category-legend-row"
            data-category={segment.key}
            className="flex items-baseline gap-2 text-sm"
          >
            <span
              aria-hidden
              className={cn("size-2.5 shrink-0 self-center rounded-full", segment.fill)}
            />
            <span className="min-w-0 flex-1 truncate">{segment.label}</span>
            {/* The share is the ink and the amount is the gloss, which is the
                reverse of how this row was first drawn. The amount was
                `font-medium` in full ink and the percentage was 11px muted in a
                `w-9` column — the smallest, greyest thing in the row. But the
                total is printed twice already (the band heading on the board,
                the committed figure two lines above); the *proportion* is the
                one fact this list adds, and it was the one being whispered.
                Both strings stay in the row, so a spec asserting either still
                passes. */}
            <span className="tabular shrink-0 text-xs text-muted-foreground">
              {formatCents(segment.cents, currency)}
            </span>
            <span className="tabular w-10 shrink-0 text-right font-medium">
              {Math.round((segment.cents / total) * 100)}%
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
