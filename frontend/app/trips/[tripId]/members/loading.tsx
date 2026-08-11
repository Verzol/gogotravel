import { Skeleton } from "@/components/ui/skeleton";

/**
 * The roster while it loads.
 *
 * Rows are the real `rounded-lg border bg-card px-3 py-2.5` at the real height,
 * so the list does not grow or shrink when the names arrive. The invite panel
 * below only renders for organizers, and this cannot know the viewer's role
 * yet — so it is left out rather than guessed at. A panel that appears is
 * better than one that vanishes.
 */
export default function MembersLoading() {
  return (
    <div className="grid gap-6" aria-busy aria-label="Loading the members">
      <section className="grid gap-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Skeleton className="h-4 w-28 rounded" />
          <Skeleton className="h-8 w-32 rounded-md" />
        </div>

        <ul className="grid gap-2">
          {[0, 1, 2].map((i) => (
            <li
              key={i}
              className="flex items-center gap-3 rounded-lg border border-border bg-card px-3 py-2.5"
            >
              <Skeleton className="size-8 shrink-0 rounded-full" />
              <div className="grid min-w-0 flex-1 gap-1.5">
                <Skeleton className="h-4 w-32 rounded" />
                <Skeleton className="h-3 w-44 rounded" />
              </div>
              <Skeleton className="h-5 w-16 shrink-0 rounded-full" />
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
