import { Skeleton } from "@/components/ui/skeleton";

/**
 * What the timeline shows while its days are in flight.
 *
 * **Every size here was measured against the rendered page** (2026-08-10). The
 * version this replaces was written to look plausible and got three things
 * wrong, all of which moved content at the top of the screen when the data
 * landed:
 *
 *   - **It had no unscheduled pool.** "Ideas without a day" is the first thing
 *     the real timeline renders — an 86px dashed card above the first day — and
 *     leaving it out pushed every day heading up by 86px plus a 28px gap, then
 *     dropped them back down on arrival.
 *   - Its day headings were ~28px against a real 41px, and its tickets 64px
 *     against a real 73px, so the error compounded down the page.
 *   - It omitted the "Add to this day" control that closes every non-empty day.
 *
 * Measured at 1440x900:
 *
 *     pool 86px · gap-7 (28px) between sections
 *     day header 41px · ticket 73px · gap-2.5 (10px) between tickets
 *     day section 329px with three tickets
 *
 * Two sections is what the fold holds: 900px of viewport less ~197px of trip
 * header leaves ~703px, and pool + gap + one day is already 443. Everything
 * past that grows when the data lands, below where anybody is looking.
 *
 * The pool is drawn even though it is empty on most trips. It renders
 * unconditionally in `TimelineBoard`, so a skeleton without it is wrong on
 * every trip rather than on some of them.
 */
export default function TimelineLoading() {
  return (
    <div className="grid gap-7" aria-busy aria-label="Loading the timeline">
      {/* Ideas without a day. 86px, dashed, and it comes first. */}
      <section className="rounded-lg border border-dashed border-border bg-muted/20 p-3">
        <div className="flex items-center justify-between gap-3">
          <Skeleton className="h-5 w-40 rounded" />
          <Skeleton className="h-8 w-24 rounded-md" />
        </div>
        <Skeleton className="mt-3 h-5 w-80 rounded" />
      </section>

      {[0, 1].map((day) => (
        <div key={day} className="grid">
          {/* 41px, matching the sticky day header's padding and border. */}
          <div className="-mx-4 flex items-baseline gap-3 border-b border-border px-4 py-2">
            <Skeleton className="h-5 w-12 rounded" />
            <Skeleton className="h-5 w-28 rounded" />
            <Skeleton className="hidden h-4 w-20 rounded sm:block" />
          </div>

          <div className="mt-3 grid gap-2.5">
            {[0, 1, 2].map((row) => (
              <div key={row} className="flex gap-3">
                {/* The time gutter, hidden below `sm` exactly as the rail hides it. */}
                <Skeleton className="mt-2 hidden h-4 w-14 shrink-0 rounded sm:block" />
                <Skeleton className="h-[73px] flex-1 rounded-lg" />
              </div>
            ))}
          </div>

          {/* "Add to this day", which closes every day that has anything in it. */}
          <Skeleton className="mt-3 h-8 w-36 rounded-md" />
        </div>
      ))}
    </div>
  );
}
