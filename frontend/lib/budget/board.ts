import { categoryKey } from "@/lib/budget/categories";

/**
 * The droppable identity of a budget board section.
 *
 * **The board's axis is the category, and this is the third axis it has had.**
 * It was a category board until 2026-08-06, cut on the argument that filing a
 * cost under "Food" is the least frequent job on the page. It was a date-grouped
 * list, then a board of one column per day. It is a category board again, and
 * the argument that cut it is what changed: the question this screen is opened
 * with is "what is this trip costing us, and on what" — reading spend *by kind*
 * is the job, and filing is the gesture that keeps that reading true.
 *
 * The day did not survive the move. `spent_on` is still written (quick-add
 * stamps today, the dialog can back-date, the CSV export prints it) but nothing
 * on the board shows it, and a row that needs a date in words puts it in its
 * note.
 *
 * **Sections are not computed here.** `categorySections` in
 * ./categories.ts already returns the full list — the starter set, then whatever
 * this trip invented, then the uncategorised pile — deduplicated through
 * `categoryKey`. That list renders in full whether or not a section holds
 * anything: an empty section has to exist *before* there is anything in it, or
 * there is nowhere to drop. That is the whole difference between a board and a
 * grouped list.
 */

/** Namespaced so a section id can never collide with a card's uuid. */
export const SECTION_DROPPABLE_PREFIX = "cat:";

export function sectionDroppableId(section: string): string {
  return `${SECTION_DROPPABLE_PREFIX}${categoryKey(section)}`;
}

/**
 * The folded category key a droppable id means, or `undefined` if it is not a
 * section at all.
 *
 * Two different questions — "which section" and "is this even a section" — and
 * one return value cannot answer both, so the not-a-section case gets
 * `undefined` and every real answer is a string. `handleDragEnd` guards on
 * exactly that distinction, and the uncategorised pile is a real answer with a
 * real key rather than an absence.
 */
export function sectionKeyOf(droppableId: string): string | undefined {
  if (!droppableId.startsWith(SECTION_DROPPABLE_PREFIX)) return undefined;
  return droppableId.slice(SECTION_DROPPABLE_PREFIX.length);
}
