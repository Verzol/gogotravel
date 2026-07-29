"use client";

import { useState } from "react";
import { Clock3, Plus } from "lucide-react";
import { toast } from "sonner";

import { setActivityTime } from "@/app/actions/activities";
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
import { formatDuration, formatTimeRange } from "@/lib/format";
import { idleState, type FormState } from "@/lib/forms";
import type { Activity } from "@/lib/timeline/reorder";
import {
  addMinutes,
  clashesWith,
  durationOf,
  suggestStart,
} from "@/lib/timeline/time";
import { cn } from "@/lib/utils";

/** How long people actually book things for, as one tap instead of two fields. */
const QUICK_DURATIONS = [30, 60, 120, 180];

const CHIP =
  "inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[0.6875rem] font-medium leading-tight transition-colors";

/** An `<input type="time">` wants HH:MM; Postgres hands back HH:MM:SS. */
function toInputTime(time: string | null): string {
  return time ? time.slice(0, 5) : "";
}

/**
 * When an activity happens, and the way to change it.
 *
 * The chip sits with the status and category badges rather than in the action
 * row, because most of the time it is reading material — the time is a fact
 * about the card. It only becomes a control for someone who can edit, and an
 * activity with no time still shows the chip so there is somewhere obvious to
 * put one (PRD F4: capture the idea first, schedule it later).
 */
export function ActivityTimeChip({
  tripId,
  activityId,
  title,
  startTime,
  endTime,
  siblings = [],
  canEdit,
}: {
  tripId: string;
  activityId: string;
  title: string;
  startTime: string | null;
  endTime: string | null;
  /** Everything else in the same day or pool, for the clash hint. */
  siblings?: Activity[];
  canEdit: boolean;
}) {
  const label = formatTimeRange(startTime, endTime);

  if (!canEdit) {
    if (!label) return null;
    return (
      <span className={cn(CHIP, "border-border bg-muted text-foreground")}>
        <Clock3 className="size-3" aria-hidden />
        {label}
      </span>
    );
  }

  return (
    <TimeDialog
      tripId={tripId}
      activityId={activityId}
      title={title}
      startTime={startTime}
      endTime={endTime}
      siblings={siblings.filter((s) => s.id !== activityId)}
      label={label}
    />
  );
}

function TimeDialog({
  tripId,
  activityId,
  title,
  startTime,
  endTime,
  siblings,
  label,
}: {
  tripId: string;
  activityId: string;
  title: string;
  startTime: string | null;
  endTime: string | null;
  siblings: Activity[];
  label: string | null;
}) {
  const [open, setOpen] = useState(false);
  const [state, setState] = useState<FormState>(idleState);
  const [start, setStart] = useState(toInputTime(startTime));
  const [end, setEnd] = useState(toInputTime(endTime));

  /**
   * Opening is what seeds the fields, not rendering: an untimed card offers
   * the end of whatever is already latest that day, so tapping down a list of
   * ideas chains them rather than making you retype the clock each time.
   */
  function onOpenChange(next: boolean) {
    if (next) {
      setState(idleState);
      setStart(toInputTime(startTime) || suggestStart(siblings));
      setEnd(toInputTime(endTime));
    }
    setOpen(next);
  }

  async function submit(formData: FormData) {
    const result = await setActivityTime(idleState, formData);
    setState(result);
    if (result.ok) {
      if (result.message) toast.success(result.message);
      setOpen(false);
    }
  }

  function clear() {
    const formData = new FormData();
    formData.set("tripId", tripId);
    formData.set("activityId", activityId);
    formData.set("startTime", "");
    formData.set("endTime", "");
    void submit(formData);
  }

  const clashing = clashesWith(
    { start_time: start || null, end_time: end || null },
    siblings,
  );
  const runs = start && end ? durationOf(start, end) : null;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger
        render={
          <button
            type="button"
            aria-label={label ? `Change the time for ${title}` : `Set a time for ${title}`}
            className={cn(
              CHIP,
              "cursor-pointer",
              label
                ? "border-border bg-muted text-foreground hover:border-primary/40 hover:bg-primary/10 hover:text-primary"
                : "border-dashed border-border text-muted-foreground hover:border-primary/40 hover:bg-primary/10 hover:text-primary",
              "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
            )}
          />
        }
      >
        <Clock3 className="size-3" aria-hidden />
        {label ?? "Set time"}
      </DialogTrigger>

      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>When is {title}?</DialogTitle>
          <DialogDescription>
            An end time is optional — leave it empty for something with no set
            finish.
          </DialogDescription>
        </DialogHeader>

        <form action={submit} className="grid gap-4">
          <input type="hidden" name="tripId" value={tripId} />
          <input type="hidden" name="activityId" value={activityId} />
          <FormError>{state.error}</FormError>

          <div className="grid grid-cols-2 gap-3">
            <Field name="startTime" label="Starts" error={state.fieldErrors?.startTime} required>
              <Input
                id="startTime"
                name="startTime"
                type="time"
                value={start}
                onChange={(e) => setStart(e.target.value)}
                required
              />
            </Field>

            <Field name="endTime" label="Ends" error={state.fieldErrors?.endTime}>
              <Input
                id="endTime"
                name="endTime"
                type="time"
                value={end}
                onChange={(e) => setEnd(e.target.value)}
              />
            </Field>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {QUICK_DURATIONS.map((minutes) => (
              <Button
                key={minutes}
                type="button"
                variant="outline"
                size="xs"
                disabled={!start}
                onClick={() => setEnd(addMinutes(start, minutes))}
              >
                <Plus className="size-3" aria-hidden />
                {formatDuration(minutes)}
              </Button>
            ))}
            {runs !== null && (
              <span className="ml-auto text-xs text-muted-foreground">
                Runs {formatDuration(runs)}
              </span>
            )}
          </div>

          {clashing.length > 0 && (
            <p className="rounded-md border border-status-maybe/40 bg-status-maybe/10 px-3 py-2 text-xs text-signal-foreground">
              Overlaps {clashing.map((a) => a.title).join(", ")}. Saved anyway if
              that&rsquo;s the plan.
            </p>
          )}

          <DialogFooter className="sm:justify-between">
            {startTime ? (
              <Button type="button" variant="ghost" onClick={clear}>
                Clear time
              </Button>
            ) : (
              <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
                Cancel
              </Button>
            )}
            <SubmitButton pendingLabel="Saving">Save time</SubmitButton>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
