import type { DayWithActivities } from "@/lib/data/types";
import type { Tables } from "@/types/database";

export type Activity = Tables<"activities">;

/**
 * One day's ordering, and turning a drop into the number move_activity() wants.
 *
 * The rail renders a day in two buckets — timed rows on the line, untimed ones
 * in the tray beneath (components/timeline/day-rail.tsx). p_to_index is an
 * index into neither: it counts the *flat* list, timed first, exactly the order
 * compareActivities() produces. Getting that translation wrong moves the card
 * to a plausible-looking wrong slot, so it lives here and nowhere else.
 *
 * This module is pure so both halves can import it — lib/data/trips.ts on the
 * server, the rail in the browser. It holds no database client, which is what
 * lets a client component read it at all (docs/03-Architecture.md §5.0).
 *
 * Change it together with the ORDER BY inside public.move_activity()
 * (supabase/migrations/20260727150000_phase1_rpcs.sql) — they describe one
 * ordering, and only agreement makes the optimistic paint honest.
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

export function timedCount(day: DayWithActivities): number {
  return day.activities.filter((a) => a.start_time).length;
}

export function untimedOf(day: DayWithActivities): Activity[] {
  return day.activities.filter((a) => !a.start_time);
}

export function timedOf(day: DayWithActivities): Activity[] {
  return day.activities.filter((a) => a.start_time);
}

/**
 * The flat index for an untimed card landing at tray position `trayIndex`.
 * The tray always starts after every timed row.
 */
export function flatIndexForTray(
  day: DayWithActivities,
  trayIndex: number,
): number {
  const tray = untimedOf(day).length;
  return timedCount(day) + Math.max(0, Math.min(trayIndex, tray));
}

/**
 * Where a timed card goes when it lands on another day: the end.
 *
 * move_activity() re-sorts the destination by start_time regardless, so the
 * card takes its clock position there whatever index we send. Appending says
 * that honestly rather than pretending the drop point was respected.
 */
export function flatIndexForTimed(day: DayWithActivities): number {
  return day.activities.length;
}

/**
 * Apply a move to the in-memory day list so the drop paints before the server
 * answers. Mirrors what move_activity() will persist: the row is spliced in at
 * `toIndex`, then the whole destination day is renumbered densely from 0 and
 * re-sorted the way getTripDays() will return it.
 *
 * Returns the same array reference when nothing would change, which is the
 * signal the caller uses to skip the round trip.
 */
export function applyMove(
  days: DayWithActivities[],
  activityId: string,
  toDayId: string,
  toIndex: number,
): DayWithActivities[] {
  const fromDay = days.find((d) =>
    d.activities.some((a) => a.id === activityId),
  );
  const toDay = days.find((d) => d.id === toDayId);
  if (!fromDay || !toDay) return days;

  const activity = fromDay.activities.find((a) => a.id === activityId)!;
  const currentIndex = fromDay.activities.indexOf(activity);
  if (fromDay.id === toDay.id && currentIndex === toIndex) return days;

  const remaining = fromDay.activities.filter((a) => a.id !== activityId);
  const target = fromDay.id === toDay.id ? remaining : toDay.activities.slice();

  const clamped = Math.max(0, Math.min(toIndex, target.length));
  target.splice(clamped, 0, { ...activity, day_id: toDay.id });

  const renumbered = target
    .map((a, i) => ({ ...a, sort_order: i }))
    .sort(compareActivities);

  // Nothing observable changed — same day, same rendered order.
  if (
    fromDay.id === toDay.id &&
    renumbered.every((a, i) => a.id === fromDay.activities[i]?.id)
  ) {
    return days;
  }

  return days.map((day) => {
    if (day.id === toDay.id) return { ...day, activities: renumbered };
    if (day.id === fromDay.id) return { ...day, activities: remaining };
    return day;
  });
}
