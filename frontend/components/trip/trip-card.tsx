import Link from "next/link";
import { MapPin, Users } from "lucide-react";

import { RoleBadge } from "@/components/shared/status-badge";
import { formatDateRange, pluralize } from "@/lib/format";
import type { TripSummary } from "@/lib/data/types";

/** A trip on the dashboard. Quiet by design — the timeline is the loud view. */
export function TripCard({ trip }: { trip: TripSummary }) {
  return (
    <Link
      href={`/trips/${trip.id}/timeline`}
      data-testid="trip-card"
      className="group grid gap-3 rounded-xl border border-border bg-card p-4 shadow-xs transition-colors hover:border-primary/40 focus-visible:border-primary/40"
    >
      <div className="flex items-start justify-between gap-2">
        <h3 className="font-display text-base font-semibold leading-snug tracking-tight">
          {trip.name}
        </h3>
        <RoleBadge role={trip.role} className="shrink-0" />
      </div>

      <p className="tabular text-xs text-muted-foreground">
        {formatDateRange(trip.start_date, trip.end_date)}
      </p>

      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-border pt-3 text-xs text-muted-foreground">
        {trip.destination ? (
          <span className="inline-flex items-center gap-1.5">
            <MapPin className="size-3.5" aria-hidden />
            {trip.destination}
          </span>
        ) : (
          <span className="italic">No destination yet</span>
        )}
        <span className="inline-flex items-center gap-1.5">
          <Users className="size-3.5" aria-hidden />
          {pluralize(trip.memberCount, "member")}
        </span>
        {trip.dayCount > 0 && (
          <span className="tabular">{pluralize(trip.dayCount, "day")}</span>
        )}
      </div>
    </Link>
  );
}
