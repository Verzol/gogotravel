/**
 * Formatting for dates, times and money.
 *
 * Everything here takes the raw column value — `days.date` is a DATE string
 * ("2026-08-14") and `activities.start_time` is a TIME string ("09:30:00") —
 * and returns display text. Dates are parsed as plain calendar dates, never
 * through `new Date(string)`, which would shift them by the viewer's timezone
 * and put a trip on the wrong day.
 */

/** Parse a "YYYY-MM-DD" column value as a local calendar date. */
export function parseDate(date: string): Date {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(y, m - 1, d);
}

/** "Fri 14 Aug" */
export function formatDayLabel(date: string): string {
  return parseDate(date).toLocaleDateString(undefined, {
    weekday: "short",
    day: "numeric",
    month: "short",
  });
}

/** "Aug 14" */
export function formatShortDate(date: string): string {
  return parseDate(date).toLocaleDateString(undefined, {
    day: "numeric",
    month: "short",
  });
}

/** "Friday" */
export function formatWeekday(date: string): string {
  return parseDate(date).toLocaleDateString(undefined, { weekday: "long" });
}

/**
 * "14–21 Aug 2026", collapsing the shared month and year.
 * Returns "Dates not set" when either end is missing — both are nullable in SQL.
 */
export function formatDateRange(
  start: string | null,
  end: string | null,
): string {
  if (!start || !end) return "Dates not set";

  const s = parseDate(start);
  const e = parseDate(end);
  const sameYear = s.getFullYear() === e.getFullYear();
  const sameMonth = sameYear && s.getMonth() === e.getMonth();

  if (sameMonth) {
    return `${s.getDate()}–${e.getDate()} ${e.toLocaleDateString(undefined, {
      month: "short",
      year: "numeric",
    })}`;
  }
  if (sameYear) {
    return `${s.toLocaleDateString(undefined, {
      day: "numeric",
      month: "short",
    })} – ${e.toLocaleDateString(undefined, {
      day: "numeric",
      month: "short",
      year: "numeric",
    })}`;
  }
  const opts: Intl.DateTimeFormatOptions = {
    day: "numeric",
    month: "short",
    year: "numeric",
  };
  return `${s.toLocaleDateString(undefined, opts)} – ${e.toLocaleDateString(undefined, opts)}`;
}

/** "09:30" from a "09:30:00" TIME column. */
export function formatTime(time: string | null): string | null {
  if (!time) return null;
  const [h, m] = time.split(":");
  return `${h.padStart(2, "0")}:${m ?? "00"}`;
}

/**
 * "09:00 – 11:30", or just "09:00" when nothing says when it ends.
 *
 * An end without a start is not rendered at all: the database rejects that
 * combination (activities_end_needs_start), so showing something for it would
 * only paper over a row that should not exist.
 */
export function formatTimeRange(
  start: string | null,
  end: string | null,
): string | null {
  const from = formatTime(start);
  if (!from) return null;
  const to = formatTime(end);
  return to ? `${from} – ${to}` : from;
}

/** "2h", "45m", "1h 30m" — how long something runs, for a hint line. */
export function formatDuration(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (!h) return `${m}m`;
  return m ? `${h}h ${m}m` : `${h}h`;
}

/** Inclusive night count between two dates, or null if either is missing. */
export function nightCount(start: string | null, end: string | null): number | null {
  if (!start || !end) return null;
  const ms = parseDate(end).getTime() - parseDate(start).getTime();
  return Math.max(0, Math.round(ms / 86_400_000));
}

/** Inclusive day count — a one-date trip is 1 day, not 0. */
export function dayCount(start: string | null, end: string | null): number | null {
  const nights = nightCount(start, end);
  return nights === null ? null : nights + 1;
}

/**
 * "just now" / "2h ago" / "yesterday" / "3 Aug" — for a TIMESTAMPTZ.
 *
 * Unlike everything above this takes a real instant, not a calendar string, so
 * `new Date()` is correct here rather than the bug it would be for a DATE.
 *
 * It falls back to an absolute date after a week: "8 days ago" is arithmetic
 * the reader has to undo, while "3 Aug" is the answer they wanted.
 */
export function formatRelative(iso: string, now: Date = new Date()): string {
  const ms = now.getTime() - new Date(iso).getTime();
  const minutes = Math.floor(ms / 60_000);

  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes}m ago`;

  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;

  const days = Math.floor(hours / 24);
  if (days === 1) return "yesterday";
  if (days < 7) return `${days} days ago`;

  return new Date(iso).toLocaleDateString(undefined, {
    day: "numeric",
    month: "short",
  });
}

/** "3 days" / "1 day" */
export function pluralize(count: number, singular: string, plural?: string) {
  return `${count} ${count === 1 ? singular : (plural ?? `${singular}s`)}`;
}

export function formatCurrency(amount: number, currency: string): string {
  try {
    return new Intl.NumberFormat(undefined, {
      style: "currency",
      currency,
      maximumFractionDigits: 2,
    }).format(amount);
  } catch {
    return `${currency} ${amount.toFixed(2)}`;
  }
}
