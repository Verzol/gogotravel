"use client";

import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  pointerWithin,
  useSensor,
  useSensors,
  type Announcements,
  type CollisionDetection,
  type DragEndEvent,
  type DragStartEvent,
} from "@dnd-kit/core";
import { sortableKeyboardCoordinates } from "@dnd-kit/sortable";
import { toast } from "sonner";

import { moveActivity } from "@/app/actions/activities";
import { ActivityTicket } from "@/components/timeline/activity-ticket";
import {
  DayRail,
  DAY_DROPPABLE_PREFIX,
  type DayLabels,
} from "@/components/timeline/day-rail";
import type { DayWithActivities } from "@/lib/data/types";
import { GENERIC_ERROR } from "@/lib/forms";
import {
  applyMove,
  flatIndexForTimed,
  flatIndexForTray,
  untimedOf,
  type Activity,
} from "@/lib/timeline/reorder";

/**
 * The whole timeline as one drag surface (UC-18).
 *
 * One DndContext spans every day, because moving a card to another day is the
 * point — a context per day could only ever reorder within one.
 *
 * The drop paints immediately from local state and the server is told
 * afterwards. If it refuses, the card goes back where it was and says why: a
 * drag that silently did nothing is indistinguishable from a broken one.
 */
export function TimelineBoard({
  days: serverDays,
  labels,
  tripId,
  canEdit,
}: {
  days: DayWithActivities[];
  /** Day headings, formatted server-side and keyed by day id — see DayLabels. */
  labels: Record<string, DayLabels>;
  tripId: string;
  canEdit: boolean;
}) {
  const [days, setDays] = useState(serverDays);
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [, startTransition] = useTransition();

  // The server is the truth. Every revalidation hands down a fresh array, and
  // that array replaces whatever the optimistic paint left behind.
  const latestServerDays = useRef(serverDays);
  useEffect(() => {
    if (latestServerDays.current !== serverDays) {
      latestServerDays.current = serverDays;
      setDays(serverDays);
    }
  }, [serverDays]);

  const sensors = useSensors(
    // 8px before a drag starts, so a tap on the card's menu button stays a tap.
    useSensor(PointerSensor, { activationConstraint: { distance: 8 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const byId = useMemo(() => {
    const map = new Map<string, { activity: Activity; day: DayWithActivities }>();
    for (const day of days) {
      for (const activity of day.activities) map.set(activity.id, { activity, day });
    }
    return map;
  }, [days]);

  const dragging = draggingId ? byId.get(draggingId)?.activity : undefined;

  function handleDragEnd({ active, over }: DragEndEvent) {
    setDraggingId(null);
    if (!over) return;

    const target = resolveDrop(days, String(active.id), String(over.id));
    if (!target) return;

    const previous = days;
    const next = applyMove(previous, target.activityId, target.toDayId, target.toIndex);
    // applyMove returns the same array when the drop changes nothing rendered —
    // no point spending a round trip to reaffirm the current order.
    if (next === previous) return;

    setDays(next);

    startTransition(async () => {
      const result = await moveActivity({
        tripId,
        activityId: target.activityId,
        toDayId: target.toDayId,
        toIndex: target.toIndex,
      });

      if (!result.ok) {
        setDays(previous);
        toast.error(result.error ?? GENERIC_ERROR);
      }
    });
  }

  return (
    <DndContext
      // Without an explicit id, dnd-kit numbers its aria-describedby target
      // from a module counter that starts over on the client — the server says
      // DndDescribedBy-0, the browser says -1, and React reports it as a
      // hydration mismatch. TC-F10 fails on any console warning at all.
      id="timeline"
      sensors={sensors}
      collisionDetection={preferCards}
      accessibility={{ announcements: announcementsFor(days, labels) }}
      onDragStart={({ active }: DragStartEvent) => setDraggingId(String(active.id))}
      onDragCancel={() => setDraggingId(null)}
      onDragEnd={handleDragEnd}
    >
      <div className="grid gap-7">
        {days.map((day, index) => (
          <DayRail
            key={day.id}
            day={day}
            labels={labels[day.id]}
            index={index}
            tripId={tripId}
            canEdit={canEdit}
          />
        ))}
      </div>

      <DragOverlay>
        {dragging && (
          <div className="rotate-1 cursor-grabbing opacity-95 shadow-lg">
            <ActivityTicket activity={dragging} tripId={tripId} canEdit={false} />
          </div>
        )}
      </DragOverlay>
    </DndContext>
  );
}

/**
 * Which day, then which slot in it — in that order.
 *
 * Answering in one pass does not work here. A day droppable covers all of its
 * cards, so asking "what is nearest?" across everything answers "the day" and
 * every drop lands at the end — the first version of this reordered nothing at
 * all within a day, silently, because the day always won.
 *
 * So the pointer picks the day, which it is reliably inside of, and only that
 * day's cards compete for the slot. A day with no cards answers with itself,
 * which is what makes an empty day a valid target. closestCenter rather than
 * pointerWithin for the second pass: the sortable strategy slides siblings out
 * of the way mid-drag, so the pointer is often between two cards rather than
 * inside either.
 */
const preferCards: CollisionDetection = (args) => {
  const dayContainers = args.droppableContainers.filter((c) =>
    String(c.id).startsWith(DAY_DROPPABLE_PREFIX),
  );

  // pointerWithin has no answer for the keyboard sensor, which never has a
  // pointer — closestCenter over the days is the fallback that does.
  const day =
    pointerWithin({ ...args, droppableContainers: dayContainers })[0] ??
    closestCenter({ ...args, droppableContainers: dayContainers })[0];
  if (!day) return [];

  const dayId = String(day.id).slice(DAY_DROPPABLE_PREFIX.length);
  const cards = args.droppableContainers.filter(
    (c) =>
      !String(c.id).startsWith(DAY_DROPPABLE_PREFIX) &&
      c.data.current?.dayId === dayId,
  );

  const slot = closestCenter({ ...args, droppableContainers: cards });
  return slot.length ? slot : [day];
};

/** Which day, and which flat index inside it, a drop means. */
function resolveDrop(
  days: DayWithActivities[],
  activeId: string,
  overId: string,
): { activityId: string; toDayId: string; toIndex: number } | null {
  const active = days
    .flatMap((day) => day.activities)
    .find((activity) => activity.id === activeId);
  if (!active) return null;

  const toDay = overId.startsWith(DAY_DROPPABLE_PREFIX)
    ? days.find((day) => day.id === overId.slice(DAY_DROPPABLE_PREFIX.length))
    : days.find((day) => day.activities.some((a) => a.id === overId));
  if (!toDay) return null;

  // A timed card takes its clock position wherever it lands, so the index only
  // has to be somewhere legal — appending says "the clock decides" plainly.
  if (active.start_time) {
    return { activityId: activeId, toDayId: toDay.id, toIndex: flatIndexForTimed(toDay) };
  }

  const tray = untimedOf(toDay);
  const overTrayIndex = tray.findIndex((a) => a.id === overId);
  // Dropped on a timed card or on the day itself: the end of that day's tray.
  const trayIndex = overTrayIndex < 0 ? tray.length : overTrayIndex;

  return {
    activityId: activeId,
    toDayId: toDay.id,
    toIndex: flatIndexForTray(toDay, trayIndex),
  };
}

/**
 * What a screen reader hears. dnd-kit ships defaults, but they say "sortable
 * item" and a position number — useless when the thing being moved has a name
 * and the destination is a date.
 */
function announcementsFor(
  days: DayWithActivities[],
  labels: Record<string, DayLabels>,
): Announcements {
  const name = (id: string | number) =>
    days
      .flatMap((day) => day.activities)
      .find((activity) => activity.id === String(id))?.title ?? "activity";

  const where = (id: string | number | undefined) => {
    if (id === undefined) return null;
    const raw = String(id);
    const day = raw.startsWith(DAY_DROPPABLE_PREFIX)
      ? days.find((d) => d.id === raw.slice(DAY_DROPPABLE_PREFIX.length))
      : days.find((d) => d.activities.some((a) => a.id === raw));
    return day ? labels[day.id].label : null;
  };

  return {
    onDragStart: ({ active }) => `Picked up ${name(active.id)}.`,
    onDragOver: ({ active, over }) => {
      const there = where(over?.id);
      return there
        ? `${name(active.id)} is over ${there}.`
        : `${name(active.id)} is not over a day.`;
    },
    onDragEnd: ({ active, over }) => {
      const there = where(over?.id);
      return there
        ? `${name(active.id)} dropped on ${there}.`
        : `${name(active.id)} returned to where it was.`;
    },
    onDragCancel: ({ active }) => `Move cancelled. ${name(active.id)} stayed put.`,
  };
}
