/**
 * Formatting for dates, times and money.
 *
 * Everything here takes the raw column value — `days.date` is a DATE string
 * ("2026-08-14") and `activities.start_time` is a TIME string ("09:30:00") —
 * and returns display text. Dates are parsed as plain calendar dates, never
 * through `new Date(string)`, which would shift them by the viewer's timezone
 * and put a trip on the wrong day.
 *
 * **Every formatter here pins its locale**, and `undefined` — "use the ambient
 * one" — is a bug rather than a default. The ambient locale is not the same on
 * both sides of a render: Node picks it up from the OS and the browser from the
 * user's settings, so `undefined` made the server write "US$0.00" where the
 * client wrote "$0.00" and React threw a hydration mismatch through the whole
 * subtree. It had gone unnoticed while money and dates were only ever rendered
 * by server components; the first client component to format an amount found it
 * immediately. The same crack had already cost a debugging round in TC-D05,
 * where the *test process* rendered "10 Aug" and the dev server "Aug 10".
 *
 * en-GB for dates, because "14 Aug" is the order the product writes them in;
 * en-US for money, because that is what the currency codes in `trips.currency`
 * are conventionally rendered against. Neither is negotiable per user until
 * there is a real locale setting to read, and that would have to be handed down
 * from the server rather than sniffed on the client for exactly this reason.
 */

/**
 * Pinned so the server and the browser cannot disagree. See the note above.
 *
 * Exported because `components/ui/calendar.tsx` draws its own month and weekday
 * names and has to use this one — a calendar formatting with the machine's
 * locale is REG-12 with a new surface.
 */
export const DATE_LOCALE = "en-GB";
const MONEY_LOCALE = "en-US";

/** Parse a "YYYY-MM-DD" column value as a local calendar date. */
export function parseDate(date: string): Date {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(y, m - 1, d);
}

/**
 * The inverse: a local calendar date back to its "YYYY-MM-DD" column value.
 *
 * Built by hand rather than `toISOString().slice(0, 10)`, which converts to UTC
 * first — so a date picked at local midnight in Hanoi comes back as the day
 * before. These columns are calendar dates, not instants.
 */
export function toISODate(date: Date): string {
  const month = `${date.getMonth() + 1}`.padStart(2, "0");
  const day = `${date.getDate()}`.padStart(2, "0");
  return `${date.getFullYear()}-${month}-${day}`;
}

/** "Fri 14 Aug" */
export function formatDayLabel(date: string): string {
  return parseDate(date).toLocaleDateString(DATE_LOCALE, {
    weekday: "short",
    day: "numeric",
    month: "short",
  });
}

/** "Aug 14" */
export function formatShortDate(date: string): string {
  return parseDate(date).toLocaleDateString(DATE_LOCALE, {
    day: "numeric",
    month: "short",
  });
}

/** "Friday" */
export function formatWeekday(date: string): string {
  return parseDate(date).toLocaleDateString(DATE_LOCALE, { weekday: "long" });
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
    return `${s.getDate()}–${e.getDate()} ${e.toLocaleDateString(DATE_LOCALE, {
      month: "short",
      year: "numeric",
    })}`;
  }
  if (sameYear) {
    return `${s.toLocaleDateString(DATE_LOCALE, {
      day: "numeric",
      month: "short",
    })} – ${e.toLocaleDateString(DATE_LOCALE, {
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
  return `${s.toLocaleDateString(DATE_LOCALE, opts)} – ${e.toLocaleDateString(DATE_LOCALE, opts)}`;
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

  return new Date(iso).toLocaleDateString(DATE_LOCALE, {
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
    return new Intl.NumberFormat(MONEY_LOCALE, {
      style: "currency",
      currency,
      maximumFractionDigits: 2,
    }).format(amount);
  } catch {
    return `${currency} ${amount.toFixed(2)}`;
  }
}

/**
 * Money as it is stored: integer hundredths of the currency unit.
 *
 * The division by 100 belongs here and in `parseAmountToCents` below, and
 * nowhere else — everything from the database through lib/settlement.ts to the
 * server actions works in whole hundredths, because a float share is how a
 * split stops adding up to its total.
 */
export function formatCents(cents: number, currency: string): string {
  return formatCurrency(cents / 100, currency);
}

/** Shorthand people actually type for round numbers. */
const MULTIPLIERS: Record<string, number> = {
  k: 1_000,
  nghin: 1_000,
  tr: 1_000_000,
  trieu: 1_000_000,
  m: 1_000_000,
};

/**
 * Read a typed amount into hundredths, or null if it is not a number.
 *
 * Three rules, in the order they are applied, and all three exist because this
 * box takes what a person would write on a napkin rather than a strict format:
 *
 * 1. **A trailing k / tr / m multiplies.** "450k" is how the amount gets said
 *    out loud, and typing the zeros instead is where a factor of ten slips in.
 * 2. **When both `.` and `,` appear, the last one is the decimal point.** That
 *    covers "1.500,50" and "1,500.50" without asking which country wrote it.
 * 3. **A lone separator with exactly three digits after it is grouping.** So
 *    "1.500" and "1,500" are both fifteen hundred, while "1.5" and "12,50"
 *    stay decimal. This is the only genuinely ambiguous case — "1.500" is one
 *    and a half in some places — which is why the quick-add box prints the
 *    amount it understood before anything is saved. Guessing silently is what
 *    would be wrong, not guessing.
 *
 * `Math.round` at the end rather than a truncation: "0.145" is a person meaning
 * fifteen, and parseFloat has already lost the distinction that would let us be
 * stricter about it.
 */
export function parseAmountToCents(input: string): number | null {
  let text = input.trim().toLowerCase().replace(/\s/g, "");
  if (text === "") return null;

  let multiplier = 1;
  const suffix = text.match(/(k|nghin|nghìn|tr|trieu|triệu|m)$/);
  if (suffix) {
    const key = suffix[1].normalize("NFD").replace(/[̀-ͯ]/g, "");
    multiplier = MULTIPLIERS[key] ?? 1;
    text = text.slice(0, -suffix[1].length);
  }

  if (!/^[\d.,]+$/.test(text)) return null;

  const lastDot = text.lastIndexOf(".");
  const lastComma = text.lastIndexOf(",");
  const lastSeparator = Math.max(lastDot, lastComma);

  let normalised: string;
  if (lastSeparator === -1) {
    normalised = text;
  } else if (lastDot !== -1 && lastComma !== -1) {
    // Rule 2 — whichever came last is the decimal point.
    normalised =
      text.slice(0, lastSeparator).replace(/[.,]/g, "") +
      "." +
      text.slice(lastSeparator + 1);
  } else {
    const decimals = text.length - lastSeparator - 1;
    const grouped = text.replace(/[.,]/g, "");
    // Rule 3 — three digits after a lone separator reads as grouping, unless
    // there is more than one separator, in which case it always was.
    const separators = (text.match(/[.,]/g) ?? []).length;
    normalised =
      separators > 1 || decimals === 3
        ? grouped
        : `${text.slice(0, lastSeparator)}.${text.slice(lastSeparator + 1)}`;
  }

  if (!/^\d*\.?\d*$/.test(normalised) || normalised === "" || normalised === ".") {
    return null;
  }

  const value = Number.parseFloat(normalised);
  if (!Number.isFinite(value)) return null;

  return Math.round(value * multiplier * 100);
}
