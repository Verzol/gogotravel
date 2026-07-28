import { Skeleton } from "@/components/ui/skeleton";

export default function TimelineLoading() {
  return (
    <div className="grid gap-7" aria-busy aria-label="Loading the timeline">
      {[0, 1].map((day) => (
        <div key={day} className="grid gap-3">
          <div className="flex items-center gap-3 border-b border-border pb-2">
            <Skeleton className="h-5 w-14 rounded" />
            <Skeleton className="h-5 w-32 rounded" />
          </div>
          {[0, 1, 2].map((row) => (
            <div key={row} className="flex gap-3">
              <Skeleton className="hidden h-4 w-14 shrink-0 rounded sm:block" />
              <Skeleton className="h-16 flex-1 rounded-lg" />
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}
