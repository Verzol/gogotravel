"use client";

import { useState } from "react";
import { Pencil } from "lucide-react";
import { toast } from "sonner";

import { updateActivity } from "@/app/actions/activities";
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
import type { Activity } from "@/lib/timeline/reorder";

/**
 * Change anything about an activity except which day it is on.
 *
 * Moving between days is the drag, and the time also has its own chip on the
 * card for the common case — this is the everything-else path: a typo in the
 * title, a category picked wrong, a note to add. The time fields are here too
 * rather than left out, because updateActivity writes every column it parses
 * and a field missing from this form would be cleared by submitting it.
 */
export function EditActivityDialog({
  tripId,
  activity,
}: {
  tripId: string;
  activity: Activity;
}) {
  const [open, setOpen] = useState(false);
  const [state, setState] = useState<FormState>(idleState);

  async function formAction(formData: FormData) {
    const result = await updateActivity(idleState, formData);
    setState(result);
    if (result.ok) {
      if (result.message) toast.success(result.message);
      setOpen(false);
    }
  }

  function onOpenChange(next: boolean) {
    if (next) setState(idleState);
    setOpen(next);
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger
        render={
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label={`Edit ${activity.title}`}
            className="text-muted-foreground hover:text-foreground"
          />
        }
      >
        <Pencil className="size-4" aria-hidden />
      </DialogTrigger>

      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Edit activity</DialogTitle>
          <DialogDescription>
            Drag the card to move it to another day.
          </DialogDescription>
        </DialogHeader>

        <form action={formAction} className="grid gap-4">
          <input type="hidden" name="tripId" value={tripId} />
          <input type="hidden" name="activityId" value={activity.id} />
          <FormError>{state.error}</FormError>

          <ActivityFields
            defaults={{
              title: activity.title,
              startTime: activity.start_time,
              endTime: activity.end_time,
              category: activity.category,
              notes: activity.notes,
            }}
            fieldErrors={state.fieldErrors}
          />

          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <SubmitButton pendingLabel="Saving">Save changes</SubmitButton>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
