"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

import { deleteTrip } from "@/app/actions/trips";
import { Field, FormError } from "@/components/shared/field";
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
import { idleState, type FormState } from "@/lib/forms";

/**
 * Deleting a trip is permanent and takes everyone's plans with it, so it asks
 * for the trip name typed out rather than a yes/no (PRD F2 AC3).
 */
export function DeleteTripDialog({
  tripId,
  tripName,
}: {
  tripId: string;
  tripName: string;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [confirmName, setConfirmName] = useState("");
  const [state, setState] = useState<FormState>(idleState);

  const matches = confirmName.trim() === tripName.trim();

  async function formAction(formData: FormData) {
    const result = await deleteTrip(idleState, formData);
    setState(result);
    if (result.ok) {
      if (result.message) toast.success(result.message);
      setOpen(false);
      // This page belongs to a trip that no longer exists, so leave before
      // anything tries to re-read it.
      router.replace("/dashboard");
    }
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger
        render={<Button variant="destructive" size="sm" />}
      >
        Delete this trip
      </DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Delete {tripName}?</DialogTitle>
          <DialogDescription>
            This removes the timeline, every activity and every member for
            everyone on the trip. It cannot be undone.
          </DialogDescription>
        </DialogHeader>

        <form action={formAction} className="grid gap-4">
          <input type="hidden" name="tripId" value={tripId} />
          <FormError>{state.error}</FormError>

          <Field
            name="confirmName"
            label={`Type "${tripName}" to confirm`}
            error={state.fieldErrors?.confirmName}
            required
          >
            <Input
              id="confirmName"
              name="confirmName"
              value={confirmName}
              onChange={(e) => setConfirmName(e.target.value)}
              autoComplete="off"
              required
            />
          </Field>

          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
              Keep the trip
            </Button>
            <SubmitButton
              variant="destructive"
              disabled={!matches}
              pendingLabel="Deleting"
            >
              Delete trip
            </SubmitButton>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
