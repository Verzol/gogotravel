"use client";

import { useState } from "react";
import { toast } from "sonner";

import { createActivity } from "@/app/actions/activities";
import { Field, FormError } from "@/components/shared/field";
import { SelectInput } from "@/components/shared/select-input";
import { SubmitButton } from "@/components/shared/submit-button";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { CATEGORIES, CATEGORY_LABELS } from "@/lib/auth/roles";
import { idleState, type FormState } from "@/lib/forms";

/**
 * Add an activity to one day.
 *
 * Title is the only required field (PRD F4) — the point is to capture an idea
 * before anyone has decided when or whether it happens.
 */
export function AddActivityDialog({
  tripId,
  dayId,
  dayLabel,
  trigger,
}: {
  tripId: string;
  dayId: string;
  dayLabel: string;
  trigger: React.ReactElement;
}) {
  const [open, setOpen] = useState(false);
  const [state, setState] = useState<FormState>(idleState);

  // Handled here rather than in an effect on useActionState: the dialog closes
  // as a consequence of the submission, not of the state changing.
  async function formAction(formData: FormData) {
    const result = await createActivity(idleState, formData);
    setState(result);
    if (result.ok) {
      if (result.message) toast.success(result.message);
      setOpen(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger render={trigger} />
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Add to {dayLabel}</DialogTitle>
          <DialogDescription>
            Only the title is required. Add a time once the plan firms up.
          </DialogDescription>
        </DialogHeader>

        <form action={formAction} className="grid gap-4">
          <input type="hidden" name="tripId" value={tripId} />
          <input type="hidden" name="dayId" value={dayId} />
          <FormError>{state.error}</FormError>

          <Field name="title" label="Title" error={state.fieldErrors?.title} required>
            <Input
              id="title"
              name="title"
              placeholder="Dinner in Cais do Sodré"
              autoFocus
              required
            />
          </Field>

          <div className="grid grid-cols-2 gap-3">
            <Field name="startTime" label="Start time" error={state.fieldErrors?.startTime}>
              <Input id="startTime" name="startTime" type="time" />
            </Field>

            <Field name="category" label="Category">
              <SelectInput id="category" name="category" defaultValue="">
                <option value="">None</option>
                {CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {CATEGORY_LABELS[c]}
                  </option>
                ))}
              </SelectInput>
            </Field>
          </div>

          <Field name="notes" label="Notes">
            <Textarea
              id="notes"
              name="notes"
              rows={3}
              placeholder="Booking reference, who suggested it, anything to check."
            />
          </Field>

          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <SubmitButton pendingLabel="Adding">Add activity</SubmitButton>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
