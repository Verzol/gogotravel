"use client";

import { useDroppable } from "@dnd-kit/core";
import { SortableContext, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { Lightbulb, Plus } from "lucide-react";

import { AddActivityDialog } from "@/components/timeline/add-activity-dialog";
import {
  MovableTicket,
  SortableTicket,
} from "@/components/timeline/draggable-ticket";
import { Button } from "@/components/ui/button";
import { timedOf, untimedOf, type Activity } from "@/lib/timeline/reorder";
import { cn } from "@/lib/utils";

/** The pool as a drop target. Prefixed the same way a day is, for symmetry. */
export const POOL_DROPPABLE_ID = "pool";

/**
 * Ideas without a day yet.
 *
 * The trip-wide sibling of the untimed tray inside DayRail: a place to jot
 * down activities before deciding when they happen, then drag them onto
 * whichever Day fits.
 *
 * A card here may still carry a clock time — "the 09:00 tour, some morning" is
 * a real thing to write down before picking the day — so the pool splits into
 * timed and untimed exactly like a day does, and for the same reason: a timed
 * card sorts by its clock, so it can be moved but not reordered by hand.
 */
export function UnscheduledPool({
  activities,
  tripId,
  canEdit,
}: {
  activities: Activity[];
  tripId: string;
  canEdit: boolean;
}) {
  const { setNodeRef, isOver } = useDroppable({
    id: POOL_DROPPABLE_ID,
    disabled: !canEdit,
  });

  const timed = timedOf(activities);
  const untimed = untimedOf(activities);

  return (
    <section
      ref={setNodeRef}
      aria-labelledby="unscheduled-pool"
      className={cn(
        "rounded-lg border border-dashed border-border bg-muted/20 p-3 transition-colors",
        isOver && "bg-accent/40 ring-1 ring-ring/40",
      )}
    >
      <div className="flex items-center justify-between gap-3">
        <h3
          id="unscheduled-pool"
          className="flex items-center gap-1.5 font-mono text-[0.6875rem] uppercase tracking-[0.12em] text-muted-foreground"
        >
          <Lightbulb className="size-3.5" aria-hidden />
          Ideas without a day
        </h3>

        {canEdit && (
          <AddActivityDialog
            tripId={tripId}
            trigger={
              <Button variant="ghost" size="sm" className="text-muted-foreground">
                <Plus className="size-4" aria-hidden />
                Add idea
              </Button>
            }
          />
        )}
      </div>

      {activities.length === 0 ? (
        <p className="mt-3 text-sm text-muted-foreground">
          Nothing here — add an idea, or drag one from a day.
        </p>
      ) : (
        <div className="mt-3 grid gap-2.5">
          {timed.map((activity) => (
            <MovableTicket
              key={activity.id}
              activity={activity}
              dayId={null}
              tripId={tripId}
              canEdit={canEdit}
              siblings={activities}
            />
          ))}

          <SortableContext
            items={untimed.map((a) => a.id)}
            strategy={verticalListSortingStrategy}
          >
            {untimed.map((activity) => (
              <SortableTicket
                key={activity.id}
                activity={activity}
                dayId={null}
                tripId={tripId}
                canEdit={canEdit}
                siblings={activities}
              />
            ))}
          </SortableContext>
        </div>
      )}
    </section>
  );
}
