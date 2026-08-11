"use client"

import { useMemo, useState } from "react"
import { ChevronLeft, ChevronRight } from "lucide-react"

import { DATE_LOCALE, parseDate, toISODate } from "@/lib/format"
import { cn } from "@/lib/utils"

/**
 * A month grid.
 *
 * Hand-built rather than a dependency, for the same reason `select.tsx` exists:
 * the native `<input type="date">` hands its calendar to the browser, which
 * draws a grey system panel that no stylesheet in this repo can reach. The
 * choice here was a library or a month grid, and a month grid won on two counts
 * that are specific to this app rather than general taste:
 *
 * - **The locale is pinned.** Every formatter in `lib/format.ts` passes
 *   `DATE_LOCALE` because `undefined` means "whatever this machine has", and
 *   Node and the browser do not agree — that is REG-12, and it cost a spec
 *   once. A calendar library formats month and weekday names with its own
 *   defaults unless told otherwise, which is the same bug with a new surface.
 * - **Dates here are calendar dates, not instants.** The columns are
 *   `YYYY-MM-DD` and `parseDate` reads them as local midnight on purpose. A
 *   library that hands back a `Date` in UTC turns "1 Sept" into "31 Aug" for
 *   anybody east of Greenwich, which is everybody this app is built for.
 *
 * Keyboard: arrows move by a day or a week, PageUp/PageDown by a month, Home
 * and End to the ends of the week, Enter or Space to pick. The grid is one
 * tab stop — arrowing between 31 buttons is not navigation, it is an obstacle —
 * so `tabIndex` follows the focused day and every other cell is `-1`.
 */

/** Monday-first, matching DATE_LOCALE ("en-GB"). */
const WEEK_STARTS_ON = 1

function startOfMonth(date: Date) {
  return new Date(date.getFullYear(), date.getMonth(), 1)
}

function addDays(date: Date, days: number) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + days)
}

function addMonths(date: Date, months: number) {
  return new Date(date.getFullYear(), date.getMonth() + months, 1)
}

function sameDay(a: Date, b: Date) {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  )
}

/** The six-week window a month is drawn in, so the grid never changes height. */
function weeksOf(month: Date): Date[][] {
  const first = startOfMonth(month)
  const lead = (first.getDay() - WEEK_STARTS_ON + 7) % 7
  const start = addDays(first, -lead)

  return Array.from({ length: 6 }, (_, week) =>
    Array.from({ length: 7 }, (_, day) => addDays(start, week * 7 + day)),
  )
}

export function Calendar({
  /** The chosen day as "YYYY-MM-DD", or "" for none. */
  value,
  onSelect,
  /** Earliest selectable day, as "YYYY-MM-DD". Earlier days render disabled. */
  min,
  /** Today, from the server. A client clock disagrees across a timezone. */
  today,
  className,
}: {
  value: string
  onSelect: (date: string) => void
  min?: string
  today?: string
  className?: string
}) {
  const selected = value ? parseDate(value) : null
  const todayDate = today ? parseDate(today) : null
  const minDate = min ? parseDate(min) : null

  const [month, setMonth] = useState(() =>
    startOfMonth(selected ?? todayDate ?? new Date()),
  )
  // What the arrow keys move. It starts on the selection so the first keypress
  // is a step from where you are, not a jump to the first of the month.
  const [focused, setFocused] = useState(
    () => selected ?? todayDate ?? startOfMonth(month),
  )

  const weeks = useMemo(() => weeksOf(month), [month])

  const monthLabel = month.toLocaleDateString(DATE_LOCALE, {
    month: "long",
    year: "numeric",
  })

  // Built from a real week rather than a hardcoded list, so the names come from
  // the same pinned locale as every other date on screen.
  const weekdays = useMemo(() => {
    const start = addDays(new Date(2026, 0, 5), WEEK_STARTS_ON - 1) // a Monday
    return Array.from({ length: 7 }, (_, i) =>
      addDays(start, i).toLocaleDateString(DATE_LOCALE, { weekday: "narrow" }),
    )
  }, [])

  function moveTo(next: Date) {
    setFocused(next)
    if (
      next.getMonth() !== month.getMonth() ||
      next.getFullYear() !== month.getFullYear()
    ) {
      setMonth(startOfMonth(next))
    }
  }

  function onKeyDown(event: React.KeyboardEvent) {
    const steps: Record<string, number> = {
      ArrowLeft: -1,
      ArrowRight: 1,
      ArrowUp: -7,
      ArrowDown: 7,
    }

    if (event.key in steps) {
      event.preventDefault()
      moveTo(addDays(focused, steps[event.key]))
      return
    }

    if (event.key === "PageUp" || event.key === "PageDown") {
      event.preventDefault()
      const shift = event.key === "PageUp" ? -1 : 1
      const next = new Date(
        focused.getFullYear(),
        focused.getMonth() + shift,
        focused.getDate(),
      )
      moveTo(next)
      return
    }

    if (event.key === "Home" || event.key === "End") {
      event.preventDefault()
      const offset = (focused.getDay() - WEEK_STARTS_ON + 7) % 7
      moveTo(addDays(focused, event.key === "Home" ? -offset : 6 - offset))
    }
  }

  return (
    <div className={cn("w-64 select-none", className)}>
      <div className="flex items-center justify-between gap-1 px-1 pb-2">
        <button
          type="button"
          aria-label="Previous month"
          onClick={() => setMonth(addMonths(month, -1))}
          className="flex size-8 cursor-pointer items-center justify-center rounded-xl text-muted-foreground transition-colors hover:bg-accent hover:text-accent-foreground"
        >
          <ChevronLeft className="size-4" aria-hidden />
        </button>
        {/* aria-live so a screen reader hears the month change; the buttons
            beside it only say which direction they go. */}
        <div aria-live="polite" className="text-sm font-medium">
          {monthLabel}
        </div>
        <button
          type="button"
          aria-label="Next month"
          onClick={() => setMonth(addMonths(month, 1))}
          className="flex size-8 cursor-pointer items-center justify-center rounded-xl text-muted-foreground transition-colors hover:bg-accent hover:text-accent-foreground"
        >
          <ChevronRight className="size-4" aria-hidden />
        </button>
      </div>

      <div
        role="grid"
        aria-label={monthLabel}
        onKeyDown={onKeyDown}
        className="grid grid-cols-7 gap-0.5"
      >
        {weekdays.map((day, i) => (
          <div
            key={i}
            role="columnheader"
            aria-label={day}
            className="flex h-7 items-center justify-center text-xs font-medium text-muted-foreground"
          >
            {day}
          </div>
        ))}

        {weeks.flat().map((day) => {
          const iso = toISODate(day)
          const outside = day.getMonth() !== month.getMonth()
          const isSelected = selected !== null && sameDay(day, selected)
          const isToday = todayDate !== null && sameDay(day, todayDate)
          const disabled = minDate !== null && day < minDate

          return (
            <button
              key={iso}
              type="button"
              role="gridcell"
              disabled={disabled}
              tabIndex={sameDay(day, focused) ? 0 : -1}
              aria-selected={isSelected}
              aria-current={isToday ? "date" : undefined}
              aria-label={day.toLocaleDateString(DATE_LOCALE, {
                weekday: "long",
                day: "numeric",
                month: "long",
                year: "numeric",
              })}
              onFocus={() => setFocused(day)}
              onClick={() => onSelect(iso)}
              className={cn(
                "tabular flex h-8 cursor-pointer items-center justify-center rounded-xl text-sm transition-colors",
                "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
                "disabled:cursor-not-allowed disabled:opacity-30",
                // Outside days are shown rather than blanked: a six-week grid
                // with holes reads as broken, and the last days of the month
                // before are a real answer at the start of a trip.
                outside && !isSelected && "text-muted-foreground/60",
                !isSelected && !disabled && "hover:bg-accent hover:text-accent-foreground",
                isSelected && "bg-primary font-medium text-primary-foreground",
                // Today is a ring, never a fill: a fill next to the selection
                // gives the grid two things that look chosen.
                isToday && !isSelected && "ring-1 ring-primary/40",
              )}
            >
              {day.getDate()}
            </button>
          )
        })}
      </div>
    </div>
  )
}
