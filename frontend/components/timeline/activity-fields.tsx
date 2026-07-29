"use client";

import { Field } from "@/components/shared/field";
import { SelectInput } from "@/components/shared/select-input";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { CATEGORIES, CATEGORY_LABELS } from "@/lib/auth/roles";

/**
 * The fields an activity is made of, shared by the add and edit dialogs.
 *
 * One component so the two cannot drift: a field added to the add form but not
 * the edit form would be silently cleared the first time anyone edited, since
 * updateActivity writes every column it parses.
 */
export type ActivityDefaults = {
  title?: string;
  startTime?: string | null;
  endTime?: string | null;
  category?: string | null;
  notes?: string | null;
};

/** An `<input type="time">` wants HH:MM; Postgres hands back HH:MM:SS. */
function toInputTime(time: string | null | undefined): string {
  return time ? time.slice(0, 5) : "";
}

export function ActivityFields({
  defaults,
  fieldErrors,
}: {
  defaults?: ActivityDefaults;
  fieldErrors?: Record<string, string>;
}) {
  return (
    <>
      <Field name="title" label="Title" error={fieldErrors?.title} required>
        <Input
          id="title"
          name="title"
          placeholder="Dinner in Cais do Sodré"
          defaultValue={defaults?.title ?? ""}
          autoFocus
          required
        />
      </Field>

      <div className="grid grid-cols-2 gap-3">
        <Field name="startTime" label="Starts" error={fieldErrors?.startTime}>
          <Input
            id="startTime"
            name="startTime"
            type="time"
            defaultValue={toInputTime(defaults?.startTime)}
          />
        </Field>

        <Field name="endTime" label="Ends" error={fieldErrors?.endTime}>
          <Input
            id="endTime"
            name="endTime"
            type="time"
            defaultValue={toInputTime(defaults?.endTime)}
          />
        </Field>
      </div>

      <Field name="category" label="Category">
        <SelectInput
          id="category"
          name="category"
          defaultValue={defaults?.category ?? ""}
        >
          <option value="">None</option>
          {CATEGORIES.map((c) => (
            <option key={c} value={c}>
              {CATEGORY_LABELS[c]}
            </option>
          ))}
        </SelectInput>
      </Field>

      <Field name="notes" label="Notes">
        <Textarea
          id="notes"
          name="notes"
          rows={3}
          defaultValue={defaults?.notes ?? ""}
          placeholder="Booking reference, who suggested it, anything to check."
        />
      </Field>
    </>
  );
}
