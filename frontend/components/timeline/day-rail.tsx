"use client";

import { useDroppable } from "@dnd-kit/core";
import { SortableContext, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { Clock3, Plus } from "lucide-react";

import { AddActivityDialog } from "@/components/timeline/add-activity-dialog";
import {
  MovableTicket,
  SortableTicket,
} from "@/components/timeline/draggable-ticket";
import { Button } from "@/components/ui/button";
import type { DayWithActivities } from "@/lib/data/types";
import { formatTime } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { Tables } from "@/types/database";

/** A day as a drop target. Prefixed so a day id is never mistaken for a card. */
export const DAY_DROPPABLE_PREFIX = "day:";

/**
 * The day's two headings, formatted on the server.
 *
 * formatDayLabel and formatWeekday go through toLocaleDateString, and this
 * component now runs in the browser too — where the locale is the viewer's, not
 * the server's. Formatting here produced a hydration mismatch on every rail.
 * The strings come down as text instead, which also keeps Intl out of the
 * bundle.
 */
export type DayLabels = { label: string; weekday: string };

/**
 * The day rail — the signature view.
 *
 * A day is a departure board: a continuous vertical line with a tick per
 * scheduled item, times set in the left gutter so they align down the column.
 * Activities with no start_time sit in a tray beneath the rail, because
 * start_time is nullable and an unscheduled idea has no honest place on a
 * clock.
 *
 * That split is also why the two buckets drag differently: the tray is a
 * SortableContext because its order is the stored one, while a timed card is
 * only draggable — it can change days, but the clock places it there.
 */
export function DayRail({
  day,
  labels,
  index,
  tripId,
  canEdit,
}: {
  day: DayWithActivities;
  labels: DayLabels;
  index: number;
  tripId: string;
  canEdit: boolean;
}) {
  const timed = day.activities.filter((a) => a.start_time);
  const untimed = day.activities.filter((a) => !a.start_time);
  const isEmpty = day.activities.length === 0;

  const { setNodeRef, isOver } = useDroppable({
    id: `${DAY_DROPPABLE_PREFIX}${day.id}`,
    disabled: !canEdit,
  });

  return (
    <section
      ref={setNodeRef}
      aria-labelledby={`day-${day.id}`}
      className={cn(
        "scroll-mt-20 rounded-lg transition-colors",
        isOver && "bg-accent/40 ring-1 ring-ring/40",
      )}
    >
      <header className="sticky top-14 z-20 -mx-4 flex items-baseline gap-3 border-b border-border bg-background/95 px-4 py-2 backdrop-blur">
        <span className="tabular rounded bg-muted px-1.5 py-0.5 text-[0.6875rem] font-medium uppercase tracking-wider text-muted-foreground">
          Day {index + 1}
        </span>
        <h3 id={`day-${day.id}`} className="font-display text-base font-semibold">
          {labels.label}
        </h3>
        <span className="hidden text-xs text-muted-foreground sm:inline">
          {labels.weekday}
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
              dayLabel={labels.label}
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
              <MovableTicket
                activity={activity}
                dayId={day.id}
                tripId={tripId}
                canEdit={canEdit}
                siblings={day.activities}
              />
            </RailRow>
          ))}

          {untimed.length > 0 && (
            <div className="mt-1 grid gap-2.5 rounded-lg border border-dashed border-border bg-muted/20 p-3">
              <p className="flex items-center gap-1.5 font-mono text-[0.6875rem] uppercase tracking-[0.12em] text-muted-foreground">
                <Clock3 className="size-3.5" aria-hidden />
                No time set
              </p>
              <SortableContext
                items={untimed.map((a) => a.id)}
                strategy={verticalListSortingStrategy}
              >
                {untimed.map((activity) => (
                  <SortableTicket
                    key={activity.id}
                    activity={activity}
                    dayId={day.id}
                    tripId={tripId}
                    canEdit={canEdit}
                    siblings={day.activities}
                  />
                ))}
              </SortableContext>
            </div>
          )}
        </div>
      )}

      {canEdit && !isEmpty && (
        <AddActivityDialog
          tripId={tripId}
          dayId={day.id}
          dayLabel={labels.label}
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
 * A timed row: the clock in the gutter, the line, the ticket.
 *
 * With an end time the tick grows into a bar running the height of the card,
 * and the start and end sit at its two ends — the departure-board reading of
 * "this stretch of the day is spoken for". The bar spans the *card*, not a
 * height proportional to the duration: this is a list, not an hour grid, and
 * pretending otherwise would make a 30-minute coffee look like a 3-hour museum
 * whenever the card happened to be tall. The length is stated in the chip; the
 * bar only marks where a block starts and stops.
 *
 * The gutter collapses on phones, where the time chip on the card carries it.
 */
function RailRow({
  activity,
  children,
}: {
  activity: Tables<"activities">;
  children: React.ReactNode;
}) {
  const start = formatTime(activity.start_time);
  const end = formatTime(activity.end_time);

  return (
    <div className="flex items-stretch gap-0">
      <span className="hidden w-14 shrink-0 flex-col justify-between py-3 text-right sm:flex">
        <span className="tabular text-xs font-medium text-muted-foreground">
          {start}
        </span>
        {end && (
          <span className="tabular text-[0.6875rem] text-muted-foreground/60">
            {end}
          </span>
        )}
      </span>

      <span
        aria-hidden
        className="relative mx-3 hidden w-px shrink-0 bg-border sm:block"
      >
        {end ? (
          <span className="absolute inset-y-3 left-1/2 w-[3px] -translate-x-1/2 rounded-full bg-muted-foreground/35" />
        ) : (
          <span className="absolute left-1/2 top-3.5 size-1.5 -translate-x-1/2 rounded-full bg-border ring-2 ring-background" />
        )}
      </span>

      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}
