"use client";

import { useActionState, useEffect, useState } from "react";
import { TriangleAlert } from "lucide-react";
import { toast } from "sonner";

import { Field, FormError } from "@/components/shared/field";
import { SelectInput } from "@/components/shared/select-input";
import { SubmitButton } from "@/components/shared/submit-button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { idleState, type FormState } from "@/lib/forms";

/** Currencies offered up front. A trip has exactly one (PRD F2). */
const CURRENCIES = ["USD", "EUR", "GBP", "JPY", "AUD", "CAD", "VND", "SGD"];

type Defaults = {
  tripId?: string;
  name?: string;
  destination?: string;
  startDate?: string;
  endDate?: string;
  currency?: string;
  description?: string;
};

/**
 * Shared by "create a trip" and Settings.
 *
 * The end-date rule is checked here for a fast answer and again in the action,
 * which is where it actually counts — the CHECK constraint on trips backs both.
 */
export function TripForm({
  action,
  defaults = {},
  submitLabel,
  pendingLabel,
}: {
  action: (prev: FormState, formData: FormData) => Promise<FormState>;
  defaults?: Defaults;
  submitLabel: string;
  pendingLabel: string;
}) {
  const [state, formAction] = useActionState(action, idleState);
  const [startDate, setStartDate] = useState(defaults.startDate ?? "");
  const [endDate, setEndDate] = useState(defaults.endDate ?? "");

  useEffect(() => {
    if (state.ok && state.message) toast.success(state.message);
  }, [state]);

  const rangeInverted = Boolean(startDate && endDate && endDate < startDate);

  return (
    <form action={formAction} className="grid gap-4">
      {defaults.tripId && (
        <input type="hidden" name="tripId" value={defaults.tripId} />
      )}
      <FormError>{state.error}</FormError>

      <Field name="name" label="Trip name" error={state.fieldErrors?.name} required>
        <Input
          id="name"
          name="name"
          defaultValue={defaults.name}
          placeholder="Lisbon, finally"
          autoFocus={!defaults.tripId}
          required
        />
      </Field>

      <Field
        name="destination"
        label="Destination"
        error={state.fieldErrors?.destination}
        required
      >
        <Input
          id="destination"
          name="destination"
          defaultValue={defaults.destination}
          placeholder="Lisbon, Portugal"
          required
        />
      </Field>

      <div className="grid gap-3 sm:grid-cols-2">
        <Field
          name="startDate"
          label="Start date"
          error={state.fieldErrors?.startDate}
          required
        >
          <Input
            id="startDate"
            name="startDate"
            type="date"
            value={startDate}
            onChange={(e) => setStartDate(e.target.value)}
            required
          />
        </Field>

        <Field
          name="endDate"
          label="End date"
          error={
            state.fieldErrors?.endDate ??
            (rangeInverted ? "The end date can't come before the start date." : undefined)
          }
          required
        >
          <Input
            id="endDate"
            name="endDate"
            type="date"
            min={startDate || undefined}
            value={endDate}
            onChange={(e) => setEndDate(e.target.value)}
            required
          />
        </Field>
      </div>

      <Field
        name="currency"
        label="Currency"
        hint="One currency per trip. Everything in the budget is counted in it."
        error={state.fieldErrors?.currency}
        required
      >
        <SelectInput
          id="currency"
          name="currency"
          defaultValue={defaults.currency ?? "USD"}
        >
          {CURRENCIES.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </SelectInput>
      </Field>

      <Field name="description" label="Description">
        <Textarea
          id="description"
          name="description"
          rows={3}
          defaultValue={defaults.description}
          placeholder="What's the plan, roughly?"
        />
      </Field>

      {/*
        The action refuses a date change that would delete planned days and
        sends back the sentence describing what would be lost. Confirming
        resubmits the same fields with confirmDrop set (PRD F2 AC5).
      */}
      {state.confirm && (
        <div className="grid gap-3 rounded-lg border border-destructive/30 bg-destructive/[0.04] p-3">
          <p className="flex gap-2 text-xs leading-relaxed text-foreground">
            <TriangleAlert
              className="mt-px size-4 shrink-0 text-destructive"
              aria-hidden
            />
            {state.confirm}
          </p>
          <SubmitButton
            name="confirmDrop"
            value="true"
            variant="destructive"
            size="sm"
            className="justify-self-start"
            pendingLabel="Saving"
          >
            Save anyway
          </SubmitButton>
        </div>
      )}

      <SubmitButton
        className="mt-1 justify-self-start"
        disabled={rangeInverted}
        pendingLabel={pendingLabel}
      >
        {submitLabel}
      </SubmitButton>
    </form>
  );
}
