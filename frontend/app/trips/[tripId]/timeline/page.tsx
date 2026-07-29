import type { Metadata } from "next";
import { CalendarRange, Eye } from "lucide-react";

import { EmptyState } from "@/components/shared/empty-state";
import { TimelineBoard } from "@/components/timeline/timeline-board";
import { ButtonLink } from "@/components/ui/button";
import { canEdit as canEditRole, canManageTrip } from "@/lib/auth/roles";
import {
  getTripContext,
  getTripDays,
  getUnscheduledActivities,
} from "@/lib/data/trips";
import { formatDayLabel, formatWeekday } from "@/lib/format";

export const metadata: Metadata = { title: "Timeline" };

export default async function TimelinePage({
  params,
}: {
  params: Promise<{ tripId: string }>;
}) {
  const { tripId } = await params;
  const [{ role, trip }, days, unscheduled] = await Promise.all([
    getTripContext(tripId),
    getTripDays(tripId),
    getUnscheduledActivities(tripId),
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

      {/* The rail is a client component from here down: dragging a card to
          another day needs one drag context spanning all of them. The reads
          stay on the server, and so does date formatting — toLocaleDateString
          in the browser resolves to the viewer's locale and would not match the
          markup it is hydrating. */}
      <TimelineBoard
        days={days}
        unscheduled={unscheduled}
        labels={Object.fromEntries(
          days.map((day) => [
            day.id,
            { label: formatDayLabel(day.date), weekday: formatWeekday(day.date) },
          ]),
        )}
        tripId={tripId}
        canEdit={canEdit}
      />
    </div>
  );
}
