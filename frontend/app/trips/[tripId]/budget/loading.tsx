import { Skeleton } from "@/components/ui/skeleton";

/**
 * What the budget tab shows while its data is in flight.
 *
 * **This boundary sits under the trip layout, never above it.** `loading.tsx`
 * wraps the segment's page and everything below it; the layout stays outside.
 * That matters here for a reason that has nothing to do with speed: the layout
 * is where `getTripContext()` runs and where a non-member gets `notFound()`,
 * and a Suspense boundary above it would let the shell flush first — committing
 * **200** before the throw ever happens. TC-B17 asserts the status as well as
 * the copy. See app/not-found.tsx.
 *
 * **Every size in here was measured against the rendered page, not estimated**
 * (2026-08-10). The first version of this file was written to look right, and
 * it got the two things wrong that a skeleton has to get right:
 *
 *   - **It had the first two rows in the wrong order** — filter pills above the
 *     entry box, where the real board puts the entry box first. So the swap
 *     flipped two rows past each other at the very top of the content, which is
 *     exactly where somebody is looking.
 *   - Its cards were roughly half height (a guess) against the real 108px, and
 *     its three rail panels were identical ~150px blocks against a real
 *     385 / 637 / 331.
 *
 * The measurements, at 1440x900 with the rail beside the board:
 *
 *     composer row  40px      filter pills  24px
 *     band heading  ~25px     expense card  108px      bands: grid gap-3
 *     rail 288px wide, panels 385 / 637 / 331
 *
 * Counts cannot be measured, because nothing here knows how many expenses
 * exist. They are chosen for **the fold** rather than the document: the viewport
 * is 900px and the trip header takes ~197px, so what a person actually sees is
 * the composer, the pills, and the first band. Below that the page grows when
 * the data lands, and nobody watching the top of the screen can tell.
 *
 * `h-[108px]` on the card is a measured constant rather than a stack of lines
 * that happens to add up. The rule elsewhere in this file is that a skeleton
 * draws the real chrome and greys only the text; here the *height* is the whole
 * job, and reproducing a card's internals to arrive at it by accident would be
 * a number just as magic and harder to check.
 */
export default function BudgetLoading() {
  return (
    <div className="grid gap-6" aria-busy aria-label="Loading the budget">
      {/* The pinned strip, below `xl` only — same visibility rule as MoneyBar. */}
      <div className="flex flex-wrap items-center gap-x-8 gap-y-3 rounded-xl border border-border bg-card px-4 py-3 xl:hidden">
        {[0, 1, 2].map((i) => (
          <div key={i} className="grid gap-1.5">
            <Skeleton className="h-3 w-16 rounded" />
            <Skeleton className="h-6 w-24 rounded" />
          </div>
        ))}
      </div>

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_18rem] xl:items-start">
        <div className="grid gap-4">
          {/* Entry box, category picker, "Add an expense". 40px, and it comes
              first — this is the primary gesture on the page and the board
              leads with it. */}
          <div className="flex flex-wrap items-start gap-2">
            <Skeleton className="h-10 min-w-48 flex-1 rounded-md" />
            <Skeleton className="h-10 w-40 rounded-md" />
            <Skeleton className="h-10 w-36 rounded-md" />
          </div>

          {/* All / Needs info / Mine. 24px, and it comes second. */}
          <div className="flex flex-wrap items-center gap-1">
            <Skeleton className="h-6 w-12 rounded-full" />
            <Skeleton className="h-6 w-24 rounded-full" />
            <Skeleton className="h-6 w-14 rounded-full" />
          </div>

          <div className="grid gap-3">
            {[0, 1, 2, 3, 4].map((band) => (
              <section
                key={band}
                className="grid gap-2 rounded-xl border border-l-4 border-border bg-card/40 p-3"
              >
                <div className="flex items-center justify-between gap-3">
                  <Skeleton className="h-5 w-24 rounded" />
                  <Skeleton className="h-5 w-28 rounded" />
                </div>
                {/* Four in the first band, one in the rest. The first is the
                    only one inside the fold, so it is the only one whose count
                    changes what anybody sees. */}
                {(band === 0 ? [0, 1, 2, 3] : [0]).map((card) => (
                  <div
                    key={card}
                    className="grid h-[108px] content-center gap-2 rounded-lg border border-border bg-card px-3 py-2.5"
                  >
                    <div className="flex items-baseline justify-between gap-3">
                      <Skeleton className="h-5 w-44 rounded" />
                      <Skeleton className="h-5 w-24 rounded" />
                    </div>
                    <Skeleton className="h-4 w-64 rounded" />
                  </div>
                ))}
              </section>
            ))}
          </div>
        </div>

        {/* 385 / 637 / 331 measured. The heights are `min-h` rather than fixed:
            the settling-up panel in the middle grows with the roster, so a hard
            height would be right for one trip and wrong for every other. */}
        <aside className="grid content-start gap-4">
          {[
            { h: "min-h-[385px]", hero: true },
            { h: "min-h-[637px]", hero: false },
            { h: "min-h-[331px]", hero: false },
          ].map((panel, i) => (
            <section
              key={i}
              className={`grid content-start gap-2.5 rounded-xl border border-border bg-card p-4 ${panel.h}`}
            >
              <div className="flex items-center gap-2">
                <Skeleton className="size-6 shrink-0 rounded-md" />
                <Skeleton className="h-4 w-24 rounded" />
              </div>
              {panel.hero && <Skeleton className="h-8 w-40 rounded" />}
              <Skeleton className="h-3 w-4/5 rounded" />
              <Skeleton className="h-2 rounded-full" />
              {[0, 1, 2, 3].map((line) => (
                <Skeleton key={line} className="h-3 w-full rounded" />
              ))}
            </section>
          ))}
        </aside>
      </div>
    </div>
  );
}
