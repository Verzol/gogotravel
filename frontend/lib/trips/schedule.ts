/**
 * Where a trip sits relative to today, and how far away it is.
 *
 * Same discipline as lib/format.ts: `trips.start_date` and `trips.end_date` are
 * DATE columns ("2026-08-14"), so everything here works in plain calendar days
 * and never goes through `new Date(string)`, which would shift a date by the
 * viewer's timezone and put a trip in the wrong bucket on its first and last
 * day — exactly the days people look at the dashboard.
 *
 * These live together because the dashboard needs the same answer in three
 * places (which trip leads, what the countdown says, what folds away), and
 * three slightly different inlined date comparisons is how a trip ends up
 * "starting in 0 days" in one spot and "under way" in another.
 *
 * One caveat worth knowing: the dashboard is a server component, so "today" is
 * the *server's* date. For a solo validation build that is the developer's own
 * machine and matches. It stops matching the day this deploys somewhere in
 * another timezone, and the fix then is to pass the client's date in rather
 * than to sprinkle timezone handling through here.
 */
import { parseDate } from "@/lib/format";

export type TripPhase = "current" | "upcoming" | "past" | "undated";

/** A trip's date columns — anything with these two fields fits. */
type Dated = { start_date: string | null; end_date: string | null };

/** Today as a "YYYY-MM-DD" string, so it compares like a column value. */
export function todayISO(now: Date = new Date()): string {
  const m = `${now.getMonth() + 1}`.padStart(2, "0");
  const d = `${now.getDate()}`.padStart(2, "0");
  return `${now.getFullYear()}-${m}-${d}`;
}

/**
 * Whole days from today to `date`. Negative once the date has passed.
 *
 * Both sides are floored to midnight by parseDate, so this counts calendar
 * days rather than 24-hour blocks: a trip starting tomorrow is 1, whether it
 * is now breakfast or nearly midnight.
 */
export function daysUntil(date: string, today: string = todayISO()): number {
  const ms = parseDate(date).getTime() - parseDate(today).getTime();
  return Math.round(ms / 86_400_000);
}

/**
 * A trip is `current` on its first and last day inclusive — someone on the last
 * evening of a trip is still on it, and moving them to "past" at midnight would
 * hide the timeline they are actively using.
 */
export function tripPhase(trip: Dated, today: string = todayISO()): TripPhase {
  if (!trip.start_date) return "undated";
  const end = trip.end_date ?? trip.start_date;

  if (daysUntil(end, today) < 0) return "past";
  if (daysUntil(trip.start_date, today) > 0) return "upcoming";
  return "current";
}

/**
 * Split trips into the order the dashboard shows them.
 *
 * `lead` is the one trip worth shouting about: whatever is happening now, or
 * else the next one to start. Undated trips never lead — a trip with no dates
 * is usually a placeholder somebody has not finished creating, and promoting
 * it over a real trip leaving on Friday would be actively unhelpful.
 */
export function groupTrips<T extends Dated>(
  trips: T[],
  today: string = todayISO(),
): { lead: T | null; rest: T[]; past: T[] } {
  const current: T[] = [];
  const upcoming: T[] = [];
  const undated: T[] = [];
  const past: T[] = [];

  for (const trip of trips) {
    const bucket = { current, upcoming, past, undated }[tripPhase(trip, today)];
    bucket.push(trip);
  }

  const byStartAsc = (a: T, b: T) =>
    (a.start_date ?? "").localeCompare(b.start_date ?? "");

  current.sort(byStartAsc);
  upcoming.sort(byStartAsc);
  // Most recent first: the trip you just got back from is the one you would
  // reopen, not the one from two years ago.
  past.sort((a, b) => (b.end_date ?? b.start_date ?? "").localeCompare(a.end_date ?? a.start_date ?? ""));

  const ordered = [...current, ...upcoming];
  const lead = ordered[0] ?? null;

  return {
    lead,
    rest: [...ordered.slice(lead ? 1 : 0), ...undated],
    past,
  };
}

/**
 * The countdown sentence, or null when there is nothing honest to say.
 *
 * Null rather than a placeholder: a trip with no dates should show no
 * countdown at all (PRD F12 AC1), not "in — days".
 */
export function countdownLabel(trip: Dated, today: string = todayISO()): string | null {
  const phase = tripPhase(trip, today);
  if (phase === "undated" || !trip.start_date) return null;

  if (phase === "current") return "Happening now";
  if (phase === "past") return "Finished";

  // No fuzzy bands. "Next week" for something twelve days out is both wrong and
  // less motivating than the number — a countdown earns its place by being
  // exact, and it is the one thing on this page that changes on its own.
  const days = daysUntil(trip.start_date, today);
  return days === 1 ? "Tomorrow" : `In ${days} days`;
}
