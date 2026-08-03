import {
  ATTENDANCE_LABELS,
  ATTENDANCE_UNANSWERED,
  CATEGORY_LABELS,
  ROLE_LABELS,
  STATUS_LABELS,
  type ActivityStatus,
  type Attendance,
  type AttendanceAnswer,
  type Category,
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

/**
 * Same three colours as STATUS_STYLES, shaped for a quick-action button
 * instead of a static badge: a resting tint so the row reads as coloured even
 * before anything is pressed, and a stronger fill for whichever status is
 * already current. Shared here so a change to the palette moves the badge and
 * the button together.
 */
export const STATUS_TINTS: Record<
  ActivityStatus,
  { resting: string; active: string }
> = {
  idea: {
    resting: "text-status-idea hover:bg-status-idea/15",
    active: "bg-status-idea/20 text-status-idea ring-1 ring-status-idea/40",
  },
  maybe: {
    resting: "text-signal-foreground hover:bg-status-maybe/20",
    active:
      "bg-status-maybe/30 text-signal-foreground ring-1 ring-status-maybe/50",
  },
  confirmed: {
    resting: "text-status-confirmed hover:bg-status-confirmed/15",
    active:
      "bg-status-confirmed/20 text-status-confirmed ring-1 ring-status-confirmed/40",
  },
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

/**
 * One pastel hue per category. "other" stays neutral on purpose — it is the
 * catch-all, and giving it a hue would make it look like a fifth real
 * category rather than the absence of one.
 */
const CATEGORY_STYLES: Record<Category, string> = {
  food: "border-category-food/30 text-category-food bg-category-food/15",
  sightseeing:
    "border-category-sightseeing/30 text-category-sightseeing bg-category-sightseeing/15",
  transport:
    "border-category-transport/30 text-category-transport bg-category-transport/15",
  stay: "border-category-stay/30 text-category-stay bg-category-stay/15",
  other: "border-border text-muted-foreground bg-transparent",
};

export function CategoryBadge({
  category,
  className,
}: {
  category: Category;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-full border px-2 py-0.5 text-[0.6875rem] font-medium leading-tight",
        CATEGORY_STYLES[category],
        className,
      )}
    >
      {CATEGORY_LABELS[category]}
    </span>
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

/**
 * `null` is "hasn't answered yet". It gets its own muted, italic treatment
 * rather than a fourth colour: it is the absence of an answer, not an answer.
 */
export function AttendanceLabel({
  attendance,
  className,
}: {
  attendance: AttendanceAnswer;
  className?: string;
}) {
  if (attendance === null) {
    return (
      <span className={cn("text-xs font-medium italic text-muted-foreground", className)}>
        {ATTENDANCE_UNANSWERED}
      </span>
    );
  }

  return (
    <span className={cn("text-xs font-medium", ATTENDANCE_STYLES[attendance], className)}>
      {ATTENDANCE_LABELS[attendance]}
    </span>
  );
}
