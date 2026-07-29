import type { Activity } from "@/lib/timeline/reorder";

/**
 * Clock arithmetic for the timeline.
 *
 * Postgres stores `start_time` / `end_time` as TIME with no date, so the only
 * place the overnight rule exists is here: `end_time < start_time` means the
 * next morning (a 23:00 sleeper bus arriving 06:00 is an ordinary trip
 * activity, not bad data). Every comparison below goes through normalise() so
 * that rule is implemented once.
 *
 * Pure, like reorder.ts, so the browser and the server can both import it.
 */

/** The default a day with nothing scheduled starts at. */
export const DEFAULT_START = "09:00";

const DAY = 24 * 60;

/** "09:30" → 570. Accepts the "09:30:00" Postgres hands back. */
export function toMinutes(time: string): number {
  const [h, m] = time.split(":");
  return Number(h) * 60 + Number(m ?? 0);
}

/** 570 → "09:30", wrapping past midnight. */
export function fromMinutes(minutes: number): string {
  const wrapped = ((minutes % DAY) + DAY) % DAY;
  const h = Math.floor(wrapped / 60);
  const m = wrapped % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

export function addMinutes(time: string, minutes: number): string {
  return fromMinutes(toMinutes(time) + minutes);
}

/** Minutes between start and end, counting an overnight end as the next day. */
export function durationOf(start: string, end: string): number {
  const [from, to] = normalise(start, end);
  return to - from;
}

/**
 * An activity as a half-open minute range, always with `to >= from`.
 *
 * A missing end becomes a single minute rather than a zero-length point, so
 * two things pinned to the same clock time still register as a clash while
 * something starting exactly when another ends does not.
 */
function normalise(start: string, end: string | null): [number, number] {
  const from = toMinutes(start);
  if (!end) return [from, from + 1];
  const to = toMinutes(end);
  return [from, to <= from ? to + DAY : to];
}

/**
 * Do two scheduled activities share any part of the clock?
 *
 * The candidate is also compared a day either side of itself, because an
 * overnight range runs past midnight and would otherwise miss anything early
 * the following morning.
 */
export function clashes(
  a: { start_time: string | null; end_time: string | null },
  b: { start_time: string | null; end_time: string | null },
): boolean {
  if (!a.start_time || !b.start_time) return false;

  const [aFrom, aTo] = normalise(a.start_time, a.end_time);
  const [bFrom, bTo] = normalise(b.start_time, b.end_time);

  return [-DAY, 0, DAY].some(
    (shift) => aFrom < bTo + shift && bFrom + shift < aTo,
  );
}

/** Everything on the day that would share the clock with `candidate`. */
export function clashesWith(
  candidate: { start_time: string | null; end_time: string | null },
  siblings: Activity[],
): Activity[] {
  if (!candidate.start_time) return [];
  return siblings.filter((sibling) => clashes(candidate, sibling));
}

/**
 * A sensible time to offer when someone opens the picker on an untimed card.
 *
 * The end of whatever is already latest on that day, so tapping through a
 * day's ideas chains them one after another instead of retyping the clock
 * each time. An empty day starts the morning.
 */
export function suggestStart(siblings: Activity[]): string {
  const latest = siblings
    .filter((a) => a.start_time)
    .map((a) => toMinutes(a.end_time ?? a.start_time!))
    .sort((a, b) => a - b)
    .at(-1);

  return latest === undefined ? DEFAULT_START : fromMinutes(latest);
}
