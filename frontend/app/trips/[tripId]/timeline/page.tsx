import type { Metadata } from "next";
import { CalendarRange, Eye } from "lucide-react";

import { EmptyState } from "@/components/shared/empty-state";
import { DayRail } from "@/components/timeline/day-rail";
import { ButtonLink } from "@/components/ui/button";
import { canEdit as canEditRole, canManageTrip } from "@/lib/auth/roles";
import { getTripContext, getTripDays } from "@/lib/data/trips";

export const metadata: Metadata = { title: "Timeline" };

export default async function TimelinePage({
  params,
}: {
  params: Promise<{ tripId: string }>;
}) {
  const { tripId } = await params;
  const [{ role, trip }, days] = await Promise.all([
    getTripContext(tripId),
    getTripDays(tripId),
  ]);

  const canEdit = canEditRole(role);

  if (days.length === 0) {
    return (
      <EmptyState
        icon={CalendarRange}
        title="No days yet"
        description={
          canManageTrip(role)
            ? "Days are generated from the trip's date range. Set the dates and the timeline fills in."
            : "The organizer hasn't set the trip dates yet."
        }
        action={
          canManageTrip(role) ? (
            <ButtonLink size="sm" href={`/trips/${trip.id}/settings`}>
              Set the dates
            </ButtonLink>
          ) : undefined
        }
      />
    );
  }

  return (
    <div className="grid gap-7">
      {!canEdit && (
        <p className="flex items-center gap-2 rounded-md border border-border bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
          <Eye className="size-3.5 shrink-0" aria-hidden />
          You&rsquo;re a viewer on this trip, so the timeline is read-only.
        </p>
      )}

      {days.map((day, index) => (
        <DayRail
          key={day.id}
          day={day}
          index={index}
          tripId={tripId}
          canEdit={canEdit}
        />
      ))}
    </div>
  );
}
