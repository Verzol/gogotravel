"use client";

import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { cn } from "@/lib/utils";

/** One row of the list. `label` is what is read; `value` is what is posted. */
export type SelectOption = {
  value: string;
  label: string;
  disabled?: boolean;
};

/**
 * A form picker shaped like `Input`, drawing its own list.
 *
 * It used to be a native `<select>` "deliberately", for FormData and for the
 * platform's own keyboard handling. Both are still true of this one — the Base
 * UI root renders a hidden input for `name`, and the trigger is a labelable
 * `<button>` so `Field`'s `htmlFor` still reaches it — and the OS-drawn option
 * list, which no stylesheet could touch, is gone. See `components/ui/select.tsx`
 * for the full argument.
 *
 * Options are a prop rather than `<option>` children because the underlying
 * items are `Select.Item`, and passing `<option>` through would only look like
 * it worked.
 */
export function SelectInput({
  id,
  name,
  options,
  value,
  defaultValue,
  onValueChange,
  placeholder,
  disabled,
  required,
  className,
  "aria-label": ariaLabel,
  "data-testid": testId,
}: {
  id?: string;
  name?: string;
  options: SelectOption[];
  value?: string;
  defaultValue?: string;
  onValueChange?: (value: string) => void;
  /** Shown when nothing is selected. Most callers pass an empty-value option
   *  instead, which is a real choice rather than an absence. */
  placeholder?: string;
  disabled?: boolean;
  required?: boolean;
  className?: string;
  "aria-label"?: string;
  "data-testid"?: string;
}) {
  return (
    <Select
      name={name}
      value={value}
      defaultValue={defaultValue}
      disabled={disabled}
      required={required}
      // Without this the trigger renders the raw value — "custom", or a user's
      // uuid. `items` is the value→label map SelectValue reads.
      items={options}
      // A null value would render the placeholder; every caller here treats ""
      // as a real option ("Nobody yet", "All categories"), so it is passed
      // through untouched.
      onValueChange={(next) => onValueChange?.((next ?? "") as string)}
    >
      <SelectTrigger
        id={id}
        aria-label={ariaLabel}
        data-testid={testId}
        className={cn(className)}
      >
        <SelectValue placeholder={placeholder} className="truncate" />
      </SelectTrigger>
      <SelectContent>
        {options.map((option) => (
          <SelectItem
            key={option.value}
            value={option.value}
            disabled={option.disabled}
          >
            {option.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
