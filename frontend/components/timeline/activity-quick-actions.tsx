"use client";

import { useState, useTransition } from "react";
import { Check, CircleDashed, CircleDot, Trash2 } from "lucide-react";
import { toast } from "sonner";

import { deleteActivity, setActivityStatus } from "@/app/actions/activities";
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
import { STATUS_TINTS } from "@/components/shared/status-badge";
import { EditActivityDialog } from "@/components/timeline/edit-activity-dialog";
import { STATUS_LABELS, type ActivityStatus } from "@/lib/auth/roles";
import { idleState, type FormState } from "@/lib/forms";
import type { Activity } from "@/lib/timeline/reorder";
import { cn } from "@/lib/utils";

const STATUS_ICONS = {
  idea: CircleDashed,
  maybe: CircleDot,
  confirmed: Check,
} as const;

const STATUS_ORDER: ActivityStatus[] = ["idea", "maybe", "confirmed"];

/**
 * Per-activity actions, right on the ticket — no menu to open first.
 *
 * Three status buttons rather than one "next status" toggle: jumping straight
 * to Confirmed from Idea is one tap instead of two, and the currently-set one
 * stays visible (filled) so the row also doubles as a status readout.
 */
export function ActivityQuickActions({
  tripId,
  activity,
  className,
}: {
  tripId: string;
  activity: Activity;
  className?: string;
}) {
  const [pending, startTransition] = useTransition();
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const { id: activityId, title } = activity;
  const status = activity.status as ActivityStatus;

  function run(action: (p: FormState, f: FormData) => Promise<FormState>, fields: Record<string, string>) {
    const formData = new FormData();
    formData.set("tripId", tripId);
    formData.set("activityId", activityId);
    Object.entries(fields).forEach(([k, v]) => formData.set(k, v));

    startTransition(async () => {
      const result = await action(idleState, formData);
      if (result.error) toast.error(result.error);
      else if (result.message) toast.success(result.message);
    });
  }

  return (
    <div className={cn("flex items-center gap-0.5", className)}>
      {STATUS_ORDER.map((s) => {
        const Icon = STATUS_ICONS[s];
        const isCurrent = s === status;
        return (
          <Button
            key={s}
            type="button"
            variant="ghost"
            size="icon-sm"
            disabled={pending || isCurrent}
            aria-label={`Mark ${title} as ${STATUS_LABELS[s]}`}
            aria-pressed={isCurrent}
            className={cn(
              isCurrent ? STATUS_TINTS[s].active : STATUS_TINTS[s].resting,
            )}
            onClick={() => run(setActivityStatus, { status: s })}
          >
            <Icon className="size-4" aria-hidden />
          </Button>
        );
      })}

      <span className="ml-1 flex items-center gap-0.5">
        <EditActivityDialog tripId={tripId} activity={activity} />

        {/*
          Deleting is the one action here with no way back — the others are a
          single tap to reverse — so it asks first. Everything else stays
          one-tap on purpose.
        */}
        <AlertDialog open={confirmingDelete} onOpenChange={setConfirmingDelete}>
          <AlertDialogTrigger
            render={
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                disabled={pending}
                aria-label={`Remove ${title}`}
                className="text-muted-foreground hover:bg-destructive/15 hover:text-destructive"
              />
            }
          >
            <Trash2 className="size-4" aria-hidden />
          </AlertDialogTrigger>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Remove &ldquo;{title}&rdquo;?</AlertDialogTitle>
              <AlertDialogDescription>
                It disappears from the timeline for everyone on the trip, and
                there is no undo. You can always add it again.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Keep it</AlertDialogCancel>
              <AlertDialogAction
                disabled={pending}
                className="bg-destructive text-white hover:bg-destructive/90"
                onClick={() => run(deleteActivity, {})}
              >
                Remove
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </span>
    </div>
  );
}
