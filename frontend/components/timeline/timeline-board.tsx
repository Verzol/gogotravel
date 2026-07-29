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
import {
  POOL_DROPPABLE_ID,
  UnscheduledPool,
} from "@/components/timeline/unscheduled-pool";
import type { DayWithActivities } from "@/lib/data/types";
import { GENERIC_ERROR } from "@/lib/forms";
import {
  applyMove,
  flatIndexForTimed,
  flatIndexForTray,
  untimedOf,
  type Activity,
  type TimelineState,
} from "@/lib/timeline/reorder";

/**
 * The whole timeline as one drag surface (UC-18).
 *
 * One DndContext spans every day plus the unscheduled pool, because moving a
 * card to another day — or into/out of the pool — is the point: a context per
 * container could only ever reorder within one.
 *
 * The drop paints immediately from local state and the server is told
 * afterwards. If it refuses, the card goes back where it was and says why: a
 * drag that silently did nothing is indistinguishable from a broken one.
 */
export function TimelineBoard({
  days: serverDays,
  unscheduled: serverUnscheduled,
  labels,
  tripId,
  canEdit,
}: {
  days: DayWithActivities[];
  /** Activities with no day yet — the pool above the day list. */
  unscheduled: Activity[];
  /** Day headings, formatted server-side and keyed by day id — see DayLabels. */
  labels: Record<string, DayLabels>;
  tripId: string;
  canEdit: boolean;
}) {
  const [state, setState] = useState<TimelineState>({
    days: serverDays,
    unscheduled: serverUnscheduled,
  });
  const { days, unscheduled } = state;
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [, startTransition] = useTransition();

  // The server is the truth. Every revalidation hands down fresh arrays, and
  // those replace whatever the optimistic paint left behind.
  const latestServerDays = useRef(serverDays);
  const latestServerUnscheduled = useRef(serverUnscheduled);
  useEffect(() => {
    if (
      latestServerDays.current !== serverDays ||
      latestServerUnscheduled.current !== serverUnscheduled
    ) {
      latestServerDays.current = serverDays;
      latestServerUnscheduled.current = serverUnscheduled;
      setState({ days: serverDays, unscheduled: serverUnscheduled });
    }
  }, [serverDays, serverUnscheduled]);

  const sensors = useSensors(
    // 8px before a drag starts, so a tap on the card's menu button stays a tap.
    useSensor(PointerSensor, { activationConstraint: { distance: 8 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const byId = useMemo(() => {
    const map = new Map<string, Activity>();
    for (const day of days) {
      for (const activity of day.activities) map.set(activity.id, activity);
    }
    for (const activity of unscheduled) map.set(activity.id, activity);
    return map;
  }, [days, unscheduled]);

  const dragging = draggingId ? byId.get(draggingId) : undefined;

  function handleDragEnd({ active, over }: DragEndEvent) {
    setDraggingId(null);
    if (!over) return;

    const target = resolveDrop(state, String(active.id), String(over.id));
    if (!target) return;

    const previous = state;
    const next = applyMove(previous, target.activityId, target.toDayId, target.toIndex);
    // applyMove returns the same state when the drop changes nothing rendered —
    // no point spending a round trip to reaffirm the current order.
    if (next === previous) return;

    setState(next);

    startTransition(async () => {
      const result = await moveActivity({
        tripId,
        activityId: target.activityId,
        toDayId: target.toDayId,
        toIndex: target.toIndex,
      });

      if (!result.ok) {
        setState(previous);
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
      accessibility={{ announcements: announcementsFor(state, labels) }}
      onDragStart={({ active }: DragStartEvent) => setDraggingId(String(active.id))}
      onDragCancel={() => setDraggingId(null)}
      onDragEnd={handleDragEnd}
    >
      <div className="grid gap-7">
        <UnscheduledPool activities={unscheduled} tripId={tripId} canEdit={canEdit} />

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
 * Which container (a day, or the pool), then which slot in it — in that
 * order.
 *
 * Answering in one pass does not work here. A container droppable covers all
 * of its cards, so asking "what is nearest?" across everything answers "the
 * container" and every drop lands at the end — the first version of this
 * reordered nothing at all within a day, silently, because the day always
 * won.
 *
 * So the pointer picks the container, which it is reliably inside of, and
 * only that container's cards compete for the slot. An empty container
 * answers with itself, which is what makes it a valid target. closestCenter
 * rather than pointerWithin for the second pass: the sortable strategy slides
 * siblings out of the way mid-drag, so the pointer is often between two cards
 * rather than inside either.
 */
const preferCards: CollisionDetection = (args) => {
  const containers = args.droppableContainers.filter(
    (c) => String(c.id).startsWith(DAY_DROPPABLE_PREFIX) || c.id === POOL_DROPPABLE_ID,
  );

  // pointerWithin has no answer for the keyboard sensor, which never has a
  // pointer — closestCenter over the containers is the fallback that does.
  const container =
    pointerWithin({ ...args, droppableContainers: containers })[0] ??
    closestCenter({ ...args, droppableContainers: containers })[0];
  if (!container) return [];

  const containerKey =
    container.id === POOL_DROPPABLE_ID
      ? null
      : String(container.id).slice(DAY_DROPPABLE_PREFIX.length);
  const cards = args.droppableContainers.filter(
    (c) =>
      !String(c.id).startsWith(DAY_DROPPABLE_PREFIX) &&
      c.id !== POOL_DROPPABLE_ID &&
      (c.data.current?.dayId ?? null) === containerKey,
  );

  const slot = closestCenter({ ...args, droppableContainers: cards });
  return slot.length ? slot : [container];
};

/** Which container, and which flat index inside it, a drop means. */
function resolveDrop(
  state: TimelineState,
  activeId: string,
  overId: string,
): { activityId: string; toDayId: string | null; toIndex: number } | null {
  const { days, unscheduled } = state;
  const active = days
    .flatMap((day) => day.activities)
    .concat(unscheduled)
    .find((activity) => activity.id === activeId);
  if (!active) return null;

  // The pool and a day resolve the same way — both are a timed section over an
  // orderable tray — so the only thing that differs is which list to read.
  const intoPool =
    overId === POOL_DROPPABLE_ID || unscheduled.some((a) => a.id === overId);

  const toDay = intoPool
    ? undefined
    : overId.startsWith(DAY_DROPPABLE_PREFIX)
      ? days.find((day) => day.id === overId.slice(DAY_DROPPABLE_PREFIX.length))
      : days.find((day) => day.activities.some((a) => a.id === overId));
  if (!intoPool && !toDay) return null;

  const toDayId = toDay?.id ?? null;
  const target = toDay ? toDay.activities : unscheduled;

  // A timed card takes its clock position wherever it lands, so the index only
  // has to be somewhere legal — appending says "the clock decides" plainly.
  if (active.start_time) {
    return { activityId: activeId, toDayId, toIndex: flatIndexForTimed(target) };
  }

  const tray = untimedOf(target);
  const overTrayIndex = tray.findIndex((a) => a.id === overId);
  // Dropped on a timed card or on the container itself: the end of its tray.
  const trayIndex = overTrayIndex < 0 ? tray.length : overTrayIndex;

  return {
    activityId: activeId,
    toDayId,
    toIndex: flatIndexForTray(target, trayIndex),
  };
}

/**
 * What a screen reader hears. dnd-kit ships defaults, but they say "sortable
 * item" and a position number — useless when the thing being moved has a name
 * and the destination is a date (or the pool).
 */
function announcementsFor(
  state: TimelineState,
  labels: Record<string, DayLabels>,
): Announcements {
  const { days, unscheduled } = state;
  const all = days.flatMap((day) => day.activities).concat(unscheduled);

  const name = (id: string | number) =>
    all.find((activity) => activity.id === String(id))?.title ?? "activity";

  const where = (id: string | number | undefined) => {
    if (id === undefined) return null;
    const raw = String(id);
    if (raw === POOL_DROPPABLE_ID || unscheduled.some((a) => a.id === raw)) {
      return "the idea pool";
    }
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
