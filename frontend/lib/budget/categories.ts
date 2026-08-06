/**
 * Expense categories.
 *
 * Free text on the expense row, not a table. The board offers this starter set
 * plus whatever else the trip has already used, and typing a name that is not
 * on the list is all it takes to create one — see the note at the top of
 * 20260805090000_phase2b_fund_drafts_categories.sql for what that buys and what
 * it costs.
 *
 * A category with nothing in it disappears, which is why the starter set is
 * kept separately: those five sections stay on screen even while empty, so
 * there is somewhere obvious to drop the first thing.
 */

export const STARTER_CATEGORIES = [
  "Food",
  "Stay",
  "Travel",
  "Tickets",
  "Other",
] as const;

/** The section for expenses that have not been filed anywhere. */
export const UNCATEGORISED = "Uncategorised";

/**
 * The identity of a category, for comparing and grouping.
 *
 * Free text means "Food", "food" and "Food " are three different strings, and
 * without a fold they became three sections — three headers, three quick-add
 * boxes, and (because categorySwatch hashes the name) three different colours
 * for the same thing. Nothing merges them afterwards, because a rename is the
 * one operation free text cannot do.
 *
 * So comparison is case-folded and whitespace-collapsed everywhere, while the
 * casing a person typed is what gets displayed. `null` folds to the
 * uncategorised pile, which is what an expense with no category is.
 */
export function categoryKey(value: string | null | undefined): string {
  return (value ?? UNCATEGORISED).trim().replace(/\s+/g, " ").toLowerCase();
}

/**
 * A category as it should be stored: tidied, and snapped to the starter set
 * when it is one of them in a different case.
 *
 * Called on the way *in* rather than on the way out, so the fold above is a
 * safety net for rows that already exist rather than the thing holding the
 * screen together. Returns null for anything empty, which is the uncategorised
 * pile — the column is nullable and null is its only "not filed" value.
 */
export function normaliseCategory(raw: string | null | undefined): string | null {
  const tidied = (raw ?? "").trim().replace(/\s+/g, " ");
  if (tidied === "") return null;

  const starter = STARTER_CATEGORIES.find(
    (candidate) => candidate.toLowerCase() === tidied.toLowerCase(),
  );
  return starter ?? tidied;
}

/**
 * Every section the board should show, in the order it shows them: the starter
 * set first so its positions never move, then whatever this trip invented, then
 * the uncategorised pile last — it is a to-do, and a to-do belongs at the end.
 *
 * Deduplicated by categoryKey, keeping the first casing seen, so a trip that
 * already contains both "Drinks" and "drinks" renders one section rather than
 * two that can never be merged.
 */
export function categorySections(used: (string | null)[]): string[] {
  const starterKeys = new Set(STARTER_CATEGORIES.map((c) => categoryKey(c)));
  const custom = new Map<string, string>();

  for (const value of used) {
    if (!value) continue;
    const key = categoryKey(value);
    if (key === categoryKey(UNCATEGORISED)) continue;
    if (starterKeys.has(key) || custom.has(key)) continue;
    custom.set(key, value.trim().replace(/\s+/g, " "));
  }

  return [
    ...STARTER_CATEGORIES,
    ...[...custom.values()].sort((a, b) => a.localeCompare(b)),
    UNCATEGORISED,
  ];
}

/** What a section header means on the row: null is the uncategorised pile. */
export function categoryValue(section: string): string | null {
  return categoryKey(section) === categoryKey(UNCATEGORISED) ? null : section;
}

/**
 * A stable colour per name.
 *
 * Written out as whole class strings rather than composed from a hue, because
 * Tailwind only ships classes it can see in the source — a template literal
 * would compile to nothing at all and every chip would come out unstyled.
 */
const SWATCHES = [
  "bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200",
  "bg-sky-100 text-sky-900 dark:bg-sky-950 dark:text-sky-200",
  "bg-emerald-100 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-200",
  "bg-violet-100 text-violet-900 dark:bg-violet-950 dark:text-violet-200",
  "bg-rose-100 text-rose-900 dark:bg-rose-950 dark:text-rose-200",
  "bg-teal-100 text-teal-900 dark:bg-teal-950 dark:text-teal-200",
] as const;

const NEUTRAL = "bg-muted text-muted-foreground";

export function categorySwatch(section: string): string {
  const key = categoryKey(section);
  if (key === categoryKey(UNCATEGORISED)) return NEUTRAL;

  // Hashed on the folded key, not the raw string, so "Drinks" and "drinks" are
  // the same colour on the day they meet in one trip.
  let hash = 0;
  for (let i = 0; i < key.length; i += 1) {
    hash = (hash * 31 + key.charCodeAt(i)) | 0;
  }
  return SWATCHES[Math.abs(hash) % SWATCHES.length];
}
