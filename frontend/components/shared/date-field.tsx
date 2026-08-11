"use client";

import { useState } from "react";
import { CalendarDays } from "lucide-react";

import { Calendar } from "@/components/ui/calendar";
import { Input } from "@/components/ui/input";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { formatDayLabel } from "@/lib/format";
import { cn } from "@/lib/utils";

/** "YYYY-MM-DD", and a real date rather than a plausible-looking one. */
const ISO = /^\d{4}-\d{2}-\d{2}$/;

function isRealDate(value: string) {
  if (!ISO.test(value)) return false;
  const [y, m, d] = value.split("-").map(Number);
  const date = new Date(y, m - 1, d);
  return (
    date.getFullYear() === y && date.getMonth() === m - 1 && date.getDate() === d
  );
}

/**
 * A date, typed or picked.
 *
 * This replaced `<input type="date">`, and the reason is the one that keeps
 * coming up: **the browser draws that calendar**, so it arrived as a grey
 * system panel under a screen of soft rounded surfaces, and no stylesheet here
 * could reach it. Same argument as `components/ui/select.tsx`.
 *
 * **The text input is the control, and the calendar is an affordance on it.**
 * That order matters for three reasons and none of them is decoration:
 *
 * - Somebody who knows the date types it faster than they can find it in a
 *   grid, and a picker-only field takes that away.
 * - It still posts. The input keeps its `name`, so FormData is unchanged.
 * - `.fill("2026-09-01")` in a spec keeps working, and so does
 *   `toHaveValue("2026-09-01")`. Nineteen call sites across suites B, C and K
 *   never learned that this stopped being a native date input.
 *
 * The value is always the ISO string the column stores. The friendly rendering
 * ("Fri 14 Aug") sits *under* the field as a confirmation, never in it — a
 * field that reformats what you typed while you are still typing it is a field
 * that fights you.
 */
export function DateField({
  id,
  name,
  value,
  onChange,
  min,
  today,
  label,
  required,
  disabled,
  className,
}: {
  id?: string;
  name?: string;
  value: string;
  onChange: (value: string) => void;
  /** Earliest allowed day, as "YYYY-MM-DD". */
  min?: string;
  /** Today, from the server — see the note in `calendar.tsx`. */
  today?: string;
  /**
   * A short qualifier for the calendar button — "start", "end", "date spent".
   *
   * Not an `aria-label` on the input: `Field` already labels that through
   * `htmlFor`, and an aria-label would silently outrank the visible text. The
   * button is a second control inside one field, so it needs a name of its own,
   * because two of them on the same form both called "Open calendar" is an
   * announcement that says nothing.
   *
   * **It must not repeat the field's own label.** `getByLabel` matches on a
   * substring, so a button called "Pick the start date" is a second match for
   * `getByLabel("Start date")` — which is a strict-mode violation in every spec
   * that fills the trip form, and it fails as "resolved to 2 elements" rather
   * than as anything to do with a calendar.
   */
  label?: string;
  required?: boolean;
  disabled?: boolean;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const valid = isRealDate(value);

  return (
    <div className={cn("grid gap-1", className)}>
      <div className="relative">
        <Input
          id={id}
          name={name}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          required={required}
          disabled={disabled}
          placeholder="YYYY-MM-DD"
          inputMode="numeric"
          autoComplete="off"
          // Long enough for the date plus the button sitting over the end of it.
          className="pr-10"
        />
        <Popover open={open} onOpenChange={setOpen}>
          <PopoverTrigger
            render={
              <button
                type="button"
                disabled={disabled}
                // The field is already labelled; this says what the button does,
                // not what the field is for.
                aria-label={label ? `Open calendar (${label})` : "Open calendar"}
                className="absolute top-1/2 right-1 flex size-7 -translate-y-1/2 cursor-pointer items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-accent hover:text-accent-foreground disabled:cursor-not-allowed disabled:opacity-50"
              />
            }
          >
            <CalendarDays className="size-4" aria-hidden />
          </PopoverTrigger>
          <PopoverContent align="end">
            <Calendar
              value={valid ? value : ""}
              min={min}
              today={today}
              onSelect={(next) => {
                onChange(next);
                setOpen(false);
              }}
            />
          </PopoverContent>
        </Popover>
      </div>

      {/* Only once the field holds a real date. While it is half-typed there is
          nothing true to say, and guessing at "2026-09-0" would be worse than
          silence. */}
      {valid && (
        <p className="text-xs text-muted-foreground">{formatDayLabel(value)}</p>
      )}
    </div>
  );
}
