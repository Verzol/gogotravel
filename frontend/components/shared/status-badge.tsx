import {
  ATTENDANCE_LABELS,
  ROLE_LABELS,
  STATUS_LABELS,
  type ActivityStatus,
  type Attendance,
  type TripRole,
} from "@/lib/auth/roles";
import { cn } from "@/lib/utils";

/**
 * The status vocabulary, rendered consistently everywhere.
 *
 * Colour comes from the --status-* tokens, never from a hardcoded class at the
 * call site, so a change to the palette moves every status at once.
 */

const STATUS_STYLES: Record<ActivityStatus, string> = {
  idea: "border-status-idea/40 text-status-idea bg-transparent",
  maybe: "border-status-maybe/50 text-signal-foreground bg-status-maybe/15",
  confirmed:
    "border-status-confirmed/40 text-status-confirmed bg-status-confirmed/10",
};

export function StatusBadge({
  status,
  className,
}: {
  status: ActivityStatus;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-full border px-2 py-0.5 text-[0.6875rem] font-medium leading-tight",
        STATUS_STYLES[status],
        className,
      )}
    >
      {STATUS_LABELS[status]}
    </span>
  );
}

/**
 * The coloured stub on the left edge of an activity ticket — the one place
 * status is legible at a glance while scanning a day.
 */
export function StatusStub({
  status,
  className,
}: {
  status: ActivityStatus;
  className?: string;
}) {
  const fill =
    status === "confirmed"
      ? "bg-status-confirmed"
      : status === "maybe"
        ? "bg-status-maybe"
        : "bg-transparent border-l-2 border-dashed border-status-idea/60";

  return (
    <span
      aria-hidden
      className={cn(
        "absolute inset-y-0 left-0 w-1.5 rounded-l-[inherit]",
        fill,
        className,
      )}
    />
  );
}

const ROLE_STYLES: Record<TripRole, string> = {
  owner: "border-primary/30 bg-primary/10 text-primary",
  editor: "border-border bg-muted text-muted-foreground",
  viewer: "border-border bg-transparent text-muted-foreground",
};

export function RoleBadge({
  role,
  className,
}: {
  role: TripRole;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-full border px-2 py-0.5 text-[0.6875rem] font-medium leading-tight",
        ROLE_STYLES[role],
        className,
      )}
    >
      {ROLE_LABELS[role]}
    </span>
  );
}

const ATTENDANCE_STYLES: Record<Attendance, string> = {
  going: "text-status-confirmed",
  maybe: "text-signal-foreground",
  no: "text-muted-foreground line-through decoration-1",
};

export function AttendanceLabel({
  attendance,
  className,
}: {
  attendance: Attendance;
  className?: string;
}) {
  return (
    <span className={cn("text-xs font-medium", ATTENDANCE_STYLES[attendance], className)}>
      {ATTENDANCE_LABELS[attendance]}
    </span>
  );
}
