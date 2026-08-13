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
 * Every section the board should show, in the order it shows them: the
 * uncategorised pile first, then the starter set so its positions never move,
 * then whatever this trip invented.
 *
 * **The unfiled pile led to be last, and being right about what it is was not
 * the same as being right about where it goes (2026-08-11).** It is a to-do,
 * and a to-do belongs at the end — except that this one is also the *newest*
 * thing on the page. The entry box sits at the top of the board, so a cost
 * added without a category was typed at the top and appeared at the very
 * bottom, usually off screen: the one row somebody was still working on was the
 * one row they had to go looking for. First, it lands directly under the box
 * that made it, and filing it is a short drag *downwards* into a named band
 * rather than a scroll to the bottom and a long drag back up.
 *
 * The breakdown in `getTripBudget` still sorts it last, and that is not an
 * inconsistency: that list is ordered by what each category *came to*, so it is
 * answering "what is this trip costing us, and on what" — where an unfiled pile
 * leading the answer would say nothing about the trip. This list is ordered by
 * where the work is.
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
    UNCATEGORISED,
    ...STARTER_CATEGORIES,
    ...[...custom.values()].sort((a, b) => a.localeCompare(b)),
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

/**
 * The same six hues at a weight that can carry a solid shape.
 *
 * The chips above are tints — a 100/950 background under readable text — and a
 * bar segment drawn in one is invisible. Parallel to `SWATCHES` and indexed by
 * the same hash on purpose: "Food" has to be the same hue on its chip and in
 * the breakdown, or the two stop being about each other. One palette, two
 * weights, never two palettes.
 */
const BAR_SWATCHES = [
  "bg-amber-400 dark:bg-amber-500",
  "bg-sky-400 dark:bg-sky-500",
  "bg-emerald-400 dark:bg-emerald-500",
  "bg-violet-400 dark:bg-violet-500",
  "bg-rose-400 dark:bg-rose-500",
  "bg-teal-400 dark:bg-teal-500",
] as const;

/**
 * The same six hues again, this time as a whole surface.
 *
 * A band is a large area behind ordinary body text, so this weight is far
 * lighter than either of the two above — a 50/950 wash plus a border. It is a
 * *third weight of one palette*, indexed by the same hash, and it must stay
 * that way: the moment a band's amber comes from somewhere other than the chip's
 * amber, the two are free to drift and "Food" stops being one colour.
 *
 * The border colour is the load-bearing half. `CategoryBand` draws it as a
 * `border-l-4` rule, which survives at a glance where a 70%-opacity wash does
 * not — and reads on a dark background, where the wash is nearly invisible by
 * design.
 */
const BAND_SWATCHES = [
  "border-amber-300 bg-amber-50/70 dark:border-amber-800/80 dark:bg-amber-950/25",
  "border-sky-300 bg-sky-50/70 dark:border-sky-800/80 dark:bg-sky-950/25",
  "border-emerald-300 bg-emerald-50/70 dark:border-emerald-800/80 dark:bg-emerald-950/25",
  "border-violet-300 bg-violet-50/70 dark:border-violet-800/80 dark:bg-violet-950/25",
  "border-rose-300 bg-rose-50/70 dark:border-rose-800/80 dark:bg-rose-950/25",
  "border-teal-300 bg-teal-50/70 dark:border-teal-800/80 dark:bg-teal-950/25",
] as const;

const NEUTRAL = "bg-muted text-muted-foreground";
const NEUTRAL_BAR = "bg-muted-foreground/30";
const NEUTRAL_BAND = "border-border bg-muted/40 dark:bg-muted/20";

/**
 * The starter set gets its colour assigned, not hashed.
 *
 * Six slots and a hash means collisions, and two of the five names every trip
 * starts with landed on the same one: "Food" and "Travel" were both rose. That
 * was survivable while a swatch only tinted a chip beside its own label — you
 * could still read which was which — and stopped being survivable the moment
 * the breakdown drew them as two segments of one bar with a colour legend. A
 * chart whose key repeats a colour is not a key.
 *
 * So the five fixed names take five of the six deliberately, and the hash only
 * decides what a trip's own invented categories get. Two customs can still
 * collide; five starters no longer can, which is the case every trip has.
 *
 * The mapping is also just better read aloud — food amber, travel sky, stay
 * teal — but that is a bonus rather than the reason.
 */
const STARTER_SWATCH: Record<string, number> = {
  food: 0, // amber
  travel: 1, // sky
  other: 2, // emerald
  tickets: 3, // violet
  stay: 5, // teal
};

/**
 * Which of the six a name lands on.
 *
 * Custom names are hashed on the folded key, not the raw string, so "Drinks"
 * and "drinks" are the same colour on the day they meet in one trip. Returns -1
 * for the uncategorised pile, which is neutral rather than coloured — an
 * unfiled row is an absence, and giving it a hue of its own would make it read
 * as a category.
 */
function swatchIndex(section: string): number {
  const key = categoryKey(section);
  if (key === categoryKey(UNCATEGORISED)) return -1;

  const starter = STARTER_SWATCH[key];
  if (starter !== undefined) return starter;

  let hash = 0;
  for (let i = 0; i < key.length; i += 1) {
    hash = (hash * 31 + key.charCodeAt(i)) | 0;
  }
  return Math.abs(hash) % SWATCHES.length;
}

/** The chip's tint: a background to read text on. */
export function categorySwatch(section: string): string {
  const index = swatchIndex(section);
  return index === -1 ? NEUTRAL : SWATCHES[index];
}

/** The same hue as a solid fill, for a bar segment or a legend dot. */
export function categoryBar(section: string): string {
  const index = swatchIndex(section);
  return index === -1 ? NEUTRAL_BAR : BAR_SWATCHES[index];
}

/** The same hue as a whole band: border plus a wash pale enough to read on. */
export function categoryBand(section: string): string {
  const index = swatchIndex(section);
  return index === -1 ? NEUTRAL_BAND : BAND_SWATCHES[index];
}
