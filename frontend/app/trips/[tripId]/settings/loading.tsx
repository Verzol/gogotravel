import { Skeleton } from "@/components/ui/skeleton";

/**
 * Settings while the trip loads.
 *
 * `max-w-lg` and the field rhythm match page.tsx, so the form does not jump
 * sideways when TripForm replaces this. The danger zone is drawn because it is
 * unconditional on this route — the page 404s for anyone who is not the owner,
 * so there is no case where this skeleton shows and that section then does not.
 */
export default function TripSettingsLoading() {
  return (
    <div
      className="mx-auto grid w-full max-w-lg gap-8"
      aria-busy
      aria-label="Loading the trip settings"
    >
      <div className="grid gap-1.5">
        <Skeleton className="h-8 w-44 rounded" />
        <Skeleton className="h-4 w-72 rounded" />
      </div>

      <div className="grid gap-5">
        {[0, 1, 2, 3].map((field) => (
          <div key={field} className="grid gap-1.5">
            <Skeleton className="h-3.5 w-24 rounded" />
            <Skeleton className="h-9 rounded-md" />
          </div>
        ))}
        <Skeleton className="h-24 rounded-md" />
        <Skeleton className="h-9 w-32 justify-self-start rounded-md" />
      </div>

      <section className="grid gap-3 rounded-xl border border-destructive/25 bg-destructive/[0.03] p-4">
        <Skeleton className="h-4 w-28 rounded" />
        <Skeleton className="h-3 w-full rounded" />
        <Skeleton className="h-3 w-2/3 rounded" />
        <Skeleton className="mt-1 h-9 w-28 justify-self-start rounded-md" />
      </section>
    </div>
  );
}
