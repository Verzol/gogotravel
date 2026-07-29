"use client";

import { useState } from "react";
import { toast } from "sonner";

import { createActivity } from "@/app/actions/activities";
import { FormError } from "@/components/shared/field";
import { SubmitButton } from "@/components/shared/submit-button";
import { ActivityFields } from "@/components/timeline/activity-fields";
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
import { idleState, type FormState } from "@/lib/forms";

/**
 * Add an activity to one day, or — when dayId is omitted — to the trip-wide
 * pool of ideas with no day yet.
 *
 * Title is the only required field (PRD F4) — the point is to capture an idea
 * before anyone has decided when, or where, it happens.
 */
export function AddActivityDialog({
  tripId,
  dayId,
  dayLabel,
  trigger,
}: {
  tripId: string;
  dayId?: string;
  dayLabel?: string;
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
          <DialogTitle>{dayId ? `Add to ${dayLabel}` : "Add an idea"}</DialogTitle>
          <DialogDescription>
            {dayId
              ? "Only the title is required. Add a time once the plan firms up."
              : "Only the title is required. Drag it onto a day once you know when."}
          </DialogDescription>
        </DialogHeader>

        <form action={formAction} className="grid gap-4">
          <input type="hidden" name="tripId" value={tripId} />
          {dayId && <input type="hidden" name="dayId" value={dayId} />}
          <FormError>{state.error}</FormError>

          <ActivityFields fieldErrors={state.fieldErrors} />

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
