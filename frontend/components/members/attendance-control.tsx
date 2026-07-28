"use client";

import { useTransition } from "react";
import { toast } from "sonner";

import { setAttendance } from "@/app/actions/members";
import { SelectInput } from "@/components/shared/select-input";
import { ATTENDANCE_LABELS, type Attendance } from "@/lib/auth/roles";
import { idleState } from "@/lib/forms";

/**
 * Your own attendance. Everyone sets their own, including viewers — nobody is
 * left out of the headcount (PRD §2).
 */
export function AttendanceControl({
  tripId,
  attendance,
}: {
  tripId: string;
  attendance: Attendance;
}) {
  const [pending, startTransition] = useTransition();

  return (
    <label className="flex items-center gap-2 text-xs text-muted-foreground">
      <span className="whitespace-nowrap">You&rsquo;re</span>
      <SelectInput
        aria-label="Your attendance"
        defaultValue={attendance}
        disabled={pending}
        className="h-8 w-32 text-xs"
        onChange={(e) => {
          const next = e.target.value as Attendance;
          const formData = new FormData();
          formData.set("tripId", tripId);
          formData.set("attendance", next);

          startTransition(async () => {
            const result = await setAttendance(idleState, formData);
            if (result.error) toast.error(result.error);
            else toast.success(`Attendance set to ${ATTENDANCE_LABELS[next].toLowerCase()}.`);
          });
        }}
      >
        {(Object.keys(ATTENDANCE_LABELS) as Attendance[]).map((a) => (
          <option key={a} value={a}>
            {ATTENDANCE_LABELS[a]}
          </option>
        ))}
      </SelectInput>
    </label>
  );
}
