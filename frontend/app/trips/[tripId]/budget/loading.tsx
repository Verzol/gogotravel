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
 * **The chrome is real, only the text is grey.** Cards, borders, the 18rem rail
 * and the band structure are all drawn exactly as the page draws them, so when
 * the data lands nothing moves — numbers simply appear inside boxes that were
 * already in the right place. A wall of solid grey rectangles would reflow on
 * arrival, which reads as jank even though it is strictly faster than a blank
 * screen.
 *
 * Five bands because that is the starter set (lib/budget/categories.ts). A trip
 * with more will grow past this; a trip with fewer never shrinks below it,
 * because every starter section renders whether or not it holds a row.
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
        {/* The board: one full-width band per category. */}
        <div className="grid gap-4">
          {/* The row of filter pills and the quick-add line above the bands. */}
          <div className="flex flex-wrap items-center gap-2">
            <Skeleton className="h-8 w-28 rounded-full" />
            <Skeleton className="h-8 w-20 rounded-full" />
            <Skeleton className="h-8 w-16 rounded-full" />
          </div>
          <Skeleton className="h-10 rounded-lg" />

          {[0, 1, 2, 3, 4].map((band) => (
            <section
              key={band}
              className="grid gap-2 rounded-xl border border-l-4 border-border bg-card/40 p-3"
            >
              <div className="flex items-center justify-between gap-3">
                <Skeleton className="h-5 w-24 rounded" />
                <Skeleton className="h-5 w-20 rounded" />
              </div>
              {/* Two cards in the first band, one in the rest — an even three
                  down every band reads as a table, which the board is not. */}
              {(band === 0 ? [0, 1] : [0]).map((card) => (
                <div
                  key={card}
                  className="grid gap-2 rounded-lg border border-border bg-card px-3 py-2.5"
                >
                  <div className="flex items-baseline justify-between gap-3">
                    <Skeleton className="h-4 w-40 rounded" />
                    <Skeleton className="h-4 w-24 rounded" />
                  </div>
                  <Skeleton className="h-3 w-56 rounded" />
                </div>
              ))}
            </section>
          ))}
        </div>

        <aside className="grid content-start gap-4">
          {[0, 1, 2].map((panel) => (
            <section
              key={panel}
              className="grid gap-2.5 rounded-xl border border-border bg-card p-4"
            >
              <div className="flex items-center gap-2">
                <Skeleton className="size-6 shrink-0 rounded-md" />
                <Skeleton className="h-4 w-24 rounded" />
              </div>
              {panel === 0 && <Skeleton className="h-8 w-32 rounded" />}
              <Skeleton className="h-2 rounded-full" />
              <Skeleton className="h-3 w-4/5 rounded" />
              <Skeleton className="h-3 w-3/5 rounded" />
            </section>
          ))}
        </aside>
      </div>
    </div>
  );
}
