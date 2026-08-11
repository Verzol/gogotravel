import { cn } from "@/lib/utils";

export function PageHeader({
  title,
  description,
  action,
  className,
}: {
  title: string;
  description?: string;
  action?: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "flex flex-wrap items-end justify-between gap-3 pb-1",
        className,
      )}
    >
      <div className="grid gap-1">
        <h1 className="font-display text-xl font-semibold tracking-tight sm:text-2xl">
          {title}
        </h1>
        {description && (
          <p className="text-sm text-muted-foreground">{description}</p>
        )}
      </div>
      {action}
    </div>
  );
}

/**
 * A small heading that names a real section of the page, never decoration.
 *
 * **It was an all-caps mono eyebrow at 11px until 2026-08-10, and that was the
 * one piece of typographic emphasis the product had.** Uppercase plus 0.14em
 * tracking plus a monospaced face is three shouts at once, and the result was
 * muted grey anyway — so it read as loud and said nothing. Sentence case at
 * full-strength ink says more at half the volume.
 *
 * The mono face itself is untouched and is not the problem: `.tabular` routes
 * every amount, date and countdown through it, and that is deliberate — money
 * *should* read like a receipt, and monospacing is what keeps the columns in
 * BalancePanel aligned without depending on a `tnum` feature.
 *
 * Callers already pass sentence-case text, so retiring the style changed no
 * copy anywhere. `className` still composes, which is what the settings page's
 * `text-destructive` "Danger zone" relies on.
 */
export function SectionLabel({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <h2
      className={cn(
        "text-[0.8125rem] font-semibold text-foreground",
        className,
      )}
    >
      {children}
    </h2>
  );
}
