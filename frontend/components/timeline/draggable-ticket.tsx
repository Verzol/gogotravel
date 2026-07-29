"use client";

import { useDraggable } from "@dnd-kit/core";
import { useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { GripVertical } from "lucide-react";

import { ActivityTicket } from "@/components/timeline/activity-ticket";
import { cn } from "@/lib/utils";
import type { Activity } from "@/lib/timeline/reorder";

/**
 * The two ways a card can be picked up.
 *
 * An untimed card is *sortable*: it has a slot in the tray and can be put in a
 * different one. A timed card is merely *draggable* — it can leave for another
 * day, but its position there is decided by the clock, not by where it was
 * dropped (see lib/timeline/reorder.ts). Giving it a sortable slot it cannot
 * keep would be a promise the next render breaks.
 */

type TicketProps = {
  activity: Activity;
  /** Which day this card currently sits in — the collision pass reads it off
   *  the droppable to pick a slot inside the day the pointer is over. `null`
   *  means the card is in the trip-wide pool, not on any day yet. */
  dayId: string | null;
  tripId: string;
  canEdit: boolean;
  /** Passed straight through to the ticket for its clash hint. */
  siblings?: Activity[];
};

export function SortableTicket({
  activity,
  dayId,
  tripId,
  canEdit,
  siblings,
}: TicketProps) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } =
    useSortable({ id: activity.id, data: { dayId }, disabled: !canEdit });

  return (
    <div
      ref={setNodeRef}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      className={cn(isDragging && "opacity-40")}
    >
      <ActivityTicket
        activity={activity}
        tripId={tripId}
        canEdit={canEdit}
        siblings={siblings}
        handle={
          canEdit && (
            <DragHandle
              title={activity.title}
              attributes={attributes}
              listeners={listeners}
              hint="Reorder or move to another day"
            />
          )
        }
      />
    </div>
  );
}

export function MovableTicket({
  activity,
  dayId,
  tripId,
  canEdit,
  siblings,
}: TicketProps) {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({
    id: activity.id,
    data: { dayId },
    disabled: !canEdit,
  });

  return (
    <div ref={setNodeRef} className={cn(isDragging && "opacity-40")}>
      <ActivityTicket
        activity={activity}
        tripId={tripId}
        canEdit={canEdit}
        siblings={siblings}
        handle={
          canEdit && (
            <DragHandle
              title={activity.title}
              attributes={attributes}
              listeners={listeners}
              hint="Move to another day"
            />
          )
        }
      />
    </div>
  );
}

/**
 * A real button, not the card itself.
 *
 * Dragging from the whole card would swallow text selection and, worse, leave
 * the keyboard with nothing to focus — TC-F08 tabs through the page and fails
 * the moment focus lands on a bare div. touch-none goes here and only here, so
 * a finger dragged across the card body still scrolls the page.
 */
function DragHandle({
  title,
  hint,
  attributes,
  listeners,
}: {
  title: string;
  hint: string;
  attributes: ReturnType<typeof useDraggable>["attributes"];
  listeners: ReturnType<typeof useDraggable>["listeners"];
}) {
  // The button element already carries role="button"; spreading dnd-kit's copy
  // of it back on top trips jsx-a11y's redundant-role rule.
  const { role: _role, ...rest } = attributes;

  return (
    <button
      type="button"
      aria-label={`${hint}: ${title}`}
      className="-ml-1 cursor-grab touch-none rounded p-1 text-muted-foreground/60 transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring active:cursor-grabbing"
      {...rest}
      {...listeners}
    >
      <GripVertical className="size-4" aria-hidden />
    </button>
  );
}
