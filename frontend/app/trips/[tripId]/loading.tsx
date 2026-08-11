import { Skeleton } from "@/components/ui/skeleton";

/**
 * Overview's fallback, and the default for any trip segment without its own.
 *
 * The nearest boundary wins, so `budget/loading.tsx` and `members/loading.tsx`
 * shadow this for their own routes — this one covers the trip root and anything
 * that never grows a more accurate skeleton.
 *
 * Structure copied from page.tsx rather than approximated: countdown bar, the
 * roster as pills, three stat cards, then the recent list. Same reasoning as
 * the budget skeleton — the chrome is real so nothing shifts when the data
 * lands.
 */
export default function TripOverviewLoading() {
  return (
    <div className="grid gap-6" aria-busy aria-label="Loading the trip">
      <section className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card px-4 py-3.5">
        <div className="flex items-center gap-2.5">
          <Skeleton className="size-5 shrink-0 rounded" />
          <Skeleton className="h-6 w-44 rounded" />
        </div>
        <Skeleton className="h-8 w-36 rounded-md" />
      </section>

      <section className="grid gap-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Skeleton className="h-4 w-28 rounded" />
          <Skeleton className="h-8 w-24 rounded-md" />
        </div>
        <ul className="flex flex-wrap gap-2">
          {[0, 1, 2].map((i) => (
            <li
              key={i}
              className="flex items-center gap-2 rounded-full border border-border bg-card py-1 pl-1 pr-3"
            >
              <Skeleton className="size-7 shrink-0 rounded-full" />
              <Skeleton className="h-4 w-20 rounded" />
            </li>
          ))}
        </ul>
      </section>

      <section className="grid gap-3">
        <Skeleton className="h-4 w-36 rounded" />
        <div className="grid gap-3 sm:grid-cols-3">
          {[0, 1, 2].map((i) => (
            <div
              key={i}
              className="grid gap-1.5 rounded-xl border border-border bg-card px-4 py-3"
            >
              <Skeleton className="h-7 w-16 rounded" />
              <Skeleton className="h-3 w-28 rounded" />
            </div>
          ))}
        </div>
      </section>

      <section className="grid gap-3">
        <Skeleton className="h-4 w-20 rounded" />
        <ul className="grid gap-1.5">
          {[0, 1, 2].map((i) => (
            <li key={i}>
              <Skeleton className="h-4 w-3/4 rounded" />
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
