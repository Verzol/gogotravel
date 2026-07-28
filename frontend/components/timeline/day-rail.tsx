import { Clock3, Plus } from "lucide-react";

import { AddActivityDialog } from "@/components/timeline/add-activity-dialog";
import { ActivityTicket } from "@/components/timeline/activity-ticket";
import { Button } from "@/components/ui/button";
import type { DayWithActivities } from "@/lib/data/types";
import { formatDayLabel, formatTime, formatWeekday } from "@/lib/format";
import type { Tables } from "@/types/database";

/**
 * The day rail — the signature view.
 *
 * A day is a departure board: a continuous vertical line with a tick per
 * scheduled item, times set in the left gutter so they align down the column.
 * Activities with no start_time sit in a tray beneath the rail, because
 * start_time is nullable and an unscheduled idea has no honest place on a
 * clock.
 */
export function DayRail({
  day,
  index,
  tripId,
  canEdit,
}: {
  day: DayWithActivities;
  index: number;
  tripId: string;
  canEdit: boolean;
}) {
  const timed = day.activities.filter((a) => a.start_time);
  const untimed = day.activities.filter((a) => !a.start_time);
  const isEmpty = day.activities.length === 0;

  return (
    <section aria-labelledby={`day-${day.id}`} className="scroll-mt-20">
      <header className="sticky top-14 z-20 -mx-4 flex items-baseline gap-3 border-b border-border bg-background/95 px-4 py-2 backdrop-blur">
        <span className="tabular rounded bg-muted px-1.5 py-0.5 text-[0.6875rem] font-medium uppercase tracking-wider text-muted-foreground">
          Day {index + 1}
        </span>
        <h3 id={`day-${day.id}`} className="font-display text-base font-semibold">
          {formatDayLabel(day.date)}
        </h3>
        <span className="hidden text-xs text-muted-foreground sm:inline">
          {formatWeekday(day.date)}
        </span>
      </header>

      {day.note && (
        <p className="pt-2 text-xs italic text-muted-foreground">{day.note}</p>
      )}

      {isEmpty ? (
        <div className="mt-3 rounded-lg border border-dashed border-border px-4 py-6 text-center">
          <p className="text-sm text-muted-foreground">Nothing planned yet.</p>
          {canEdit && (
            <AddActivityDialog
              tripId={tripId}
              dayId={day.id}
              dayLabel={formatDayLabel(day.date)}
              trigger={
                <Button variant="outline" size="sm" className="mt-3">
                  <Plus className="size-4" aria-hidden />
                  Add the first thing
                </Button>
              }
            />
          )}
        </div>
      ) : (
        <div className="mt-3 grid gap-2.5">
          {timed.map((activity) => (
            <RailRow key={activity.id} activity={activity}>
              <ActivityTicket
                activity={activity}
                tripId={tripId}
                canEdit={canEdit}
              />
            </RailRow>
          ))}

          {untimed.length > 0 && (
            <div className="mt-1 grid gap-2.5 rounded-lg border border-dashed border-border bg-muted/20 p-3">
              <p className="flex items-center gap-1.5 font-mono text-[0.6875rem] uppercase tracking-[0.12em] text-muted-foreground">
                <Clock3 className="size-3.5" aria-hidden />
                No time set
              </p>
              {untimed.map((activity) => (
                <ActivityTicket
                  key={activity.id}
                  activity={activity}
                  tripId={tripId}
                  canEdit={canEdit}
                />
              ))}
            </div>
          )}
        </div>
      )}

      {canEdit && !isEmpty && (
        <AddActivityDialog
          tripId={tripId}
          dayId={day.id}
          dayLabel={formatDayLabel(day.date)}
          trigger={
            <Button
              variant="ghost"
              size="sm"
              className="mt-2 text-muted-foreground sm:ml-[4.5rem]"
            >
              <Plus className="size-4" aria-hidden />
              Add to this day
            </Button>
          }
        />
      )}
    </section>
  );
}

/**
 * A timed row: the clock time in the gutter, a tick on the line, the ticket.
 * The gutter collapses on phones — the time moves inside the ticket instead.
 */
function RailRow({
  activity,
  children,
}: {
  activity: Tables<"activities">;
  children: React.ReactNode;
}) {
  return (
    <div className="flex items-stretch gap-0">
      <span className="tabular hidden w-14 shrink-0 pt-3 text-right text-xs font-medium text-muted-foreground sm:block">
        {formatTime(activity.start_time)}
      </span>
      <span
        aria-hidden
        className="relative mx-3 hidden w-px shrink-0 bg-border sm:block"
      >
        <span className="absolute left-1/2 top-3.5 size-1.5 -translate-x-1/2 rounded-full bg-border ring-2 ring-background" />
      </span>
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}
