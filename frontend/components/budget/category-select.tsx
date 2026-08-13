"use client";

import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  UNCATEGORISED,
  categoryKey,
  categorySwatch,
  categoryValue,
} from "@/lib/budget/categories";
import { cn } from "@/lib/utils";

/**
 * What this expense is filed under.
 *
 * This replaces a drag-and-drop board. Filing a cost under "Food" was a
 * `DndContext`, a custom collision detector, a screen-reader live region and
 * five always-visible drop targets — a lot of surface for the least frequent
 * thing anybody does on this page, and it pushed the actual ledger below the
 * fold on every trip. None of the products in this category treat categorising
 * as a primary gesture; they all treat it as a picker.
 *
 * A picker for the same reasons as PayingSideSelect beside it: one tap on a
 * phone, and already driveable by a screen reader. It draws its own list rather
 * than the platform's — see `components/ui/select.tsx` — so specs reach it
 * through `chooseOption` rather than `selectOption`. The swatch keeps the colour
 * coding the sections used to carry. It is a **tinted chip** again as of
 * 2026-08-10, after half a day as an 8px dot.
 *
 * **The dot existed for a real reason and the reason has been answered rather
 * than forgotten.** Twelve rows each carrying two saturated pills put every drop
 * of colour on the screen into the two least important facts in a row — and,
 * worse, drowned the one signal that matters: the paying-side pill is grey until
 * somebody is named, and a scan for grey cannot work in a field of colour. What
 * changed is that `PayingSideSelect`'s unanswered state now carries a **ring as
 * well as a fill**, so it is told apart by shape and not only by hue. Do not
 * bring the chip back to a tint without checking that ring is still there.
 *
 * Same hue either way: `categorySwatch` and `categoryBar` share one hash with
 * the breakdown's segments and the band behind the row.
 *
 * **It holds no state of its own, deliberately.** The first version painted
 * optimistically with `useOptimistic` inside a transition and handed the write
 * to the board — and that put the board's "a write is in flight" flag inside
 * the child's transition, where React is free to defer it. An optimistic
 * update is not deferred, so there was a window where the select already read
 * "Travel" and the flag had not appeared yet: a spec that checked the value and
 * then waited for the flag to clear sailed through both and reloaded straight
 * into the request it was meant to be waiting for. Passed alone, failed under
 * load, exactly like the drag it replaced.
 *
 * So the value comes from the board's own optimistic copy of the row, and the
 * board updates that copy and raises its flag in the same event handler — one
 * batch, one render, no ordering to get wrong.
 */
export function CategorySelect({
  description,
  value,
  sections,
  disabled,
  onChange,
}: {
  description: string;
  /** The stored column value: a name, or null for the uncategorised pile. */
  value: string | null;
  /** Every section this trip offers, from categorySections. */
  sections: string[];
  disabled?: boolean;
  onChange: (category: string | null) => void;
}) {
  // The section whose *key* matches, not the raw string: "Food" and "food" are
  // one section everywhere else on this page and have to be one here too, or
  // the select renders with nothing selected at all.
  const current =
    sections.find(
      (section) => categoryKey(section) === categoryKey(value ?? UNCATEGORISED),
    ) ?? UNCATEGORISED;

  return (
    <Select
      value={current}
      // Value and label are the same string here, but SelectValue reads `items`
      // rather than the item list, and with none it falls back to the raw value.
      items={sections.map((section) => ({ value: section, label: section }))}
      disabled={disabled}
      onValueChange={(next) => onChange(categoryValue(next as string))}
    >
      <SelectTrigger
        size="pill"
        aria-label={`Category for ${description}`}
        data-testid="expense-category"
        className={cn(
          // Wide enough for "Uncategorised", which is the longest name the
          // starter set can hold and was clipping to "Uncateg…".
          "w-auto min-w-0 max-w-[9rem] border-transparent px-2 font-medium",
          "data-disabled:opacity-60",
          categorySwatch(current),
        )}
      >
        <SelectValue className="truncate" />
      </SelectTrigger>
      <SelectContent align="end">
        {sections.map((section) => (
          <SelectItem key={section} value={section}>
            {section}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
