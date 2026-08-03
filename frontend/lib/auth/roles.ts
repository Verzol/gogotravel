/**
 * Role helpers for hiding controls the current member cannot use.
 *
 * These gate the UI only. Every one of these rules is also enforced by RLS in
 * supabase/migrations/ — see docs/03-Architecture.md §5. A control hidden here
 * must still be rejected server-side if someone posts to the action directly.
 */

export type TripRole = "owner" | "editor" | "viewer";
export type Attendance = "going" | "maybe" | "no";
export type ActivityStatus = "idea" | "maybe" | "confirmed";

/**
 * What the roster actually knows about someone. `null` is "hasn't answered
 * yet", which is a different fact from "not going" — see the migration
 * 20260803090000_attendance_nullable.sql.
 */
export type AttendanceAnswer = Attendance | null;

/** "Organizer" is the product name for the system role `owner` (PRD §2). */
export const ROLE_LABELS: Record<TripRole, string> = {
  owner: "Organizer",
  editor: "Editor",
  viewer: "Viewer",
};

export const ATTENDANCE_LABELS: Record<Attendance, string> = {
  going: "Going",
  maybe: "Maybe",
  no: "Not going",
};

/** Shown wherever an unanswered member appears in the roster. */
export const ATTENDANCE_UNANSWERED = "Hasn't answered";

/**
 * Narrow a raw `attendance` column to something the UI can trust.
 *
 * The column is nullable and typed `string | null` by the generated types, so
 * every read site used to cast with `as Attendance` — which quietly turned
 * "hasn't answered" into "Going". Anything unrecognised becomes `null` rather
 * than a value the label maps cannot render.
 */
export function toAttendance(value: string | null | undefined): AttendanceAnswer {
  return value === "going" || value === "maybe" || value === "no" ? value : null;
}

export const STATUS_LABELS: Record<ActivityStatus, string> = {
  idea: "Idea",
  maybe: "Maybe",
  confirmed: "Confirmed",
};

/** Activity categories from PRD F4. Free text in SQL; constrained here. */
export const CATEGORIES = [
  "food",
  "sightseeing",
  "transport",
  "stay",
  "other",
] as const;
export type Category = (typeof CATEGORIES)[number];

export const CATEGORY_LABELS: Record<Category, string> = {
  food: "Food",
  sightseeing: "Sightseeing",
  transport: "Transport",
  stay: "Stay",
  other: "Other",
};

export function isOwner(role: TripRole): boolean {
  return role === "owner";
}

/** Can add and edit activities, days and places. */
export function canEdit(role: TripRole): boolean {
  return role === "owner" || role === "editor";
}

/** Trip details, invites, roles, deletion and publishing are organizer-only. */
export function canManageTrip(role: TripRole): boolean {
  return role === "owner";
}

/** A trip always has an organizer, so the organizer deletes instead of leaving. */
export function canLeaveTrip(role: TripRole): boolean {
  return role !== "owner";
}

/** Only `editor` and `viewer` can be invited — ownership transfer is deferred. */
export const INVITABLE_ROLES: Exclude<TripRole, "owner">[] = ["editor", "viewer"];
