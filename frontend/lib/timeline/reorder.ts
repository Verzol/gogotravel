import type { DayWithActivities } from "@/lib/data/types";
import type { Tables } from "@/types/database";

export type Activity = Tables<"activities">;

/**
 * One container's ordering, and turning a drop into the number move_activity()
 * wants. A "container" is either a Day or the trip-wide pool of activities
 * with no day yet (day_id IS NULL) — the same bucket the untimed tray already
 * models, just not scoped to one day.
 *
 * The rail renders a day in two buckets — timed rows on the line, untimed ones
 * in the tray beneath (components/timeline/day-rail.tsx). The pool has only
 * one bucket, since a card without a day has nowhere honest to show a clock
 * position either. p_to_index is an index into neither: it counts the *flat*
 * list, timed first, exactly the order compareActivities() produces. Getting
 * that translation wrong moves the card to a plausible-looking wrong slot, so
 * it lives here and nowhere else.
 *
 * This module is pure so both halves can import it — lib/data/trips.ts on the
 * server, the rail in the browser. It holds no database client, which is what
 * lets a client component read it at all (docs/03-Architecture.md §5.0).
 *
 * Change it together with the ORDER BY inside public.move_activity()
 * (supabase/migrations/20260729090000_activities_unscheduled_pool.sql) — they
 * describe one ordering, and only agreement makes the optimistic paint honest.
 */

/**
 * Timed before untimed; then clock time; then sort_order.
 *
 * public.move_activity() renumbers sort_order in this exact order, so a card
 * dropped at index N here is the row that ends up at index N there.
 */
export function compareActivities(
  a: { start_time: string | null; sort_order: number },
  b: { start_time: string | null; sort_order: number },
): number {
  if (a.start_time && b.start_time) {
    return a.start_time.localeCompare(b.start_time) || a.sort_order - b.sort_order;
  }
  if (a.start_time) return -1;
  if (b.start_time) return 1;
  return a.sort_order - b.sort_order;
}

/** Timed rows sort by the clock, so only the tray is freely orderable. */
export function isReorderable(activity: Activity): boolean {
  return !activity.start_time;
}

/*
 * These take a plain activity list rather than a Day so the pool can use them
 * too. A pool card may carry a time — "the 09:00 tour, some morning" is a real
 * thing to note down before picking the day — so the pool splits into timed
 * and untimed exactly like a day's rail and tray do.
 */

export function timedCount(activities: Activity[]): number {
  return activities.filter((a) => a.start_time).length;
}

export function untimedOf(activities: Activity[]): Activity[] {
  return activities.filter((a) => !a.start_time);
}

export function timedOf(activities: Activity[]): Activity[] {
  return activities.filter((a) => a.start_time);
}

/**
 * The flat index for an untimed card landing at tray position `trayIndex`.
 * The tray always starts after every timed row.
 */
export function flatIndexForTray(
  activities: Activity[],
  trayIndex: number,
): number {
  const tray = untimedOf(activities).length;
  return timedCount(activities) + Math.max(0, Math.min(trayIndex, tray));
}

/**
 * Where a timed card goes when it lands somewhere else: the end.
 *
 * move_activity() re-sorts the destination by start_time regardless, so the
 * card takes its clock position there whatever index we send. Appending says
 * that honestly rather than pretending the drop point was respected.
 */
export function flatIndexForTimed(activities: Activity[]): number {
  return activities.length;
}

/** The board's full drag state: every Day, plus the trip-wide pool. */
export type TimelineState = {
  days: DayWithActivities[];
  unscheduled: Activity[];
};

/**
 * Apply a move to the in-memory board so the drop paints before the server
 * answers. Mirrors what move_activity() will persist: the row is spliced in at
 * `toIndex`, then the whole destination container (a day, or the pool when
 * `toDayId` is null) is renumbered densely from 0 and re-sorted the way
 * getTripDays()/getUnscheduledActivities() will return it.
 *
 * Returns the same state reference when nothing would change, which is the
 * signal the caller uses to skip the round trip.
 */
export function applyMove(
  state: TimelineState,
  activityId: string,
  toDayId: string | null,
  toIndex: number,
): TimelineState {
  const { days, unscheduled } = state;

  const fromDay = days.find((d) => d.activities.some((a) => a.id === activityId));
  const fromPool = !fromDay && unscheduled.some((a) => a.id === activityId);
  if (!fromDay && !fromPool) return state;

  const toDay = toDayId ? days.find((d) => d.id === toDayId) : undefined;
  if (toDayId && !toDay) return state;

  const activity = (fromDay ? fromDay.activities : unscheduled).find(
    (a) => a.id === activityId,
  )!;

  const fromKey = fromDay ? fromDay.id : null;
  if (fromKey === toDayId) {
    const source = fromDay ? fromDay.activities : unscheduled;
    if (source.indexOf(activity) === toIndex) return state;
  }

  const remainingSource = (fromDay ? fromDay.activities : unscheduled).filter(
    (a) => a.id !== activityId,
  );
  const target =
    fromKey === toDayId ? remainingSource : (toDay ? toDay.activities : unscheduled).slice();

  const clamped = Math.max(0, Math.min(toIndex, target.length));
  target.splice(clamped, 0, { ...activity, day_id: toDayId });

  const renumbered = target
    .map((a, i) => ({ ...a, sort_order: i }))
    .sort(compareActivities);

  // Nothing observable changed — same container, same rendered order.
  const originalOrder = fromDay ? fromDay.activities : unscheduled;
  if (
    fromKey === toDayId &&
    renumbered.every((a, i) => a.id === originalOrder[i]?.id)
  ) {
    return state;
  }

  const nextDays = days.map((day) => {
    if (toDay && day.id === toDay.id) return { ...day, activities: renumbered };
    if (fromDay && day.id === fromDay.id) return { ...day, activities: remainingSource };
    return day;
  });

  const nextUnscheduled = toDayId
    ? fromPool
      ? remainingSource
      : unscheduled
    : renumbered;

  return { days: nextDays, unscheduled: nextUnscheduled };
}
