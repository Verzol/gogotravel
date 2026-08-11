/**
 * When a meter should start looking worried.
 *
 * There are two meters on the budget screen and they were drawn by two
 * different rules: the spend bar went straight from primary to destructive the
 * moment the budget was passed, and the fund bar did the same against its
 * contributions. Both jumped from "fine" to "over" with nothing in between, so
 * the only warning anybody got was the one that arrives too late to act on.
 *
 * One rule, here, used by both. The band in the middle is the whole point —
 * "you are at 85%" is the sentence that starts the conversation about chipping
 * in another round, and "you are at 105%" is the sentence that ends it.
 *
 * **A tone never blocks a write.** It is allowed to colour a bar and add a
 * clause to a line, and nothing else: the budget is a target the group set for
 * itself, not a limit the product enforces, and an expense refused for being
 * inconvenient is an expense that stops being recorded at all.
 */

export type MeterTone = "ok" | "warn" | "over";

/** Under 80% is fine, 80 to 100 is worth saying out loud, past 100 is over. */
export function meterTone(percent: number): MeterTone {
  if (percent > 100) return "over";
  if (percent >= 80) return "warn";
  return "ok";
}

/**
 * The bar's fill, per tone.
 *
 * Whole class strings rather than a composed one, for the same reason
 * `SWATCHES` in lib/budget/categories.ts is written out: Tailwind only ships
 * the classes it can find in the source, so a template literal compiles to
 * nothing and the bar comes out unstyled.
 *
 * `status-maybe` is the amber already in globals.css — the same token the
 * timeline's "maybe" state uses. It is deliberately only ever a *fill* here.
 * At oklch lightness 0.80 it is a colour to sit behind text, not to be text,
 * which is why the number beside the bar stays `foreground` until it is
 * genuinely over.
 */
export const METER_FILL: Record<MeterTone, string> = {
  ok: "bg-primary",
  warn: "bg-status-maybe",
  over: "bg-destructive",
};

/** The figure the bar is measuring, per tone. */
export const METER_TEXT: Record<MeterTone, string> = {
  ok: "text-foreground",
  warn: "text-foreground",
  over: "text-destructive",
};

/**
 * How full a meter is, as a whole-number percentage.
 *
 * Returns 0 when there is nothing to measure against, which is the honest
 * answer for a trip with no budget or a pot nobody has paid into — a division
 * by zero here would print `NaN%` into an `aria-valuenow`.
 *
 * Uncapped on purpose. The caller caps it for the bar's *width*, because a bar
 * running past its own track is a rendering bug, but the tone and any figure
 * printed beside it want the true number.
 */
export function meterPercent(part: number, whole: number | null): number {
  if (!whole || whole <= 0) return 0;
  return Math.round((part / whole) * 100);
}
