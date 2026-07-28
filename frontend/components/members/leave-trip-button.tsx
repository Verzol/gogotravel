"use client";

import { useState, useTransition } from "react";
import { LogOut } from "lucide-react";
import { toast } from "sonner";

import { leaveTrip } from "@/app/actions/members";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { idleState } from "@/lib/forms";

/** Hidden for the organizer — a trip always has one, so they delete instead. */
export function LeaveTripButton({ tripId }: { tripId: string }) {
  const [open, setOpen] = useState(false);
  const [pending, startTransition] = useTransition();

  function leave() {
    const formData = new FormData();
    formData.set("tripId", tripId);

    startTransition(async () => {
      // On success this action redirects, so only a failure returns here.
      const result = await leaveTrip(idleState, formData);
      if (result?.error) {
        setOpen(false);
        toast.error(result.error);
      }
    });
  }

  return (
    <AlertDialog open={open} onOpenChange={setOpen}>
      <AlertDialogTrigger
        render={
          <Button
            variant="ghost"
            size="sm"
            className="justify-self-start text-muted-foreground"
          />
        }
      >
        <LogOut className="size-4" aria-hidden />
        Leave this trip
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Leave this trip?</AlertDialogTitle>
          <AlertDialogDescription>
            You&rsquo;ll lose access to the timeline and the budget. You can
            rejoin with a new invite link from the organizer.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Stay</AlertDialogCancel>
          <AlertDialogAction
            onClick={leave}
            disabled={pending}
            className="bg-destructive text-white hover:bg-destructive/90"
          >
            Leave trip
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
