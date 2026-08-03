"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { requireTripRole } from "@/lib/auth/guard";
import { CATEGORIES } from "@/lib/auth/roles";
import { createClient } from "@/lib/supabase/server";
import { actionFailed, parseForm, type FormState } from "@/lib/forms";

/**
 * Activity mutations (F4 / UC-14 – UC-18).
 *
 * Activities carry their own `trip_id` (day_id is optional — an idea can sit
 * in the trip-wide pool before it has a day), which is why every action still
 * takes an explicit tripId for the role check. The tripId is only ever used to
 * decide permission; the writes below address rows by their own id, so a
 * mismatched tripId cannot redirect a write somewhere else.
 */

const STATUSES = ["idea", "maybe", "confirmed"] as const;

/** A wall-clock time, or nothing. Empty inputs post as "" rather than absent. */
const timeField = z
  .string()
  .regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use HH:MM.")
  .optional()
  .or(z.literal(""));

/**
 * The one combination SQL also refuses (activities_end_needs_start). Checked
 * here too so it comes back as a field error rather than a 23514 the form
 * cannot explain.
 */
const endNeedsStart = (v: { startTime?: string; endTime?: string }) =>
  !v.endTime || !!v.startTime;
const END_NEEDS_START = { message: "Set a start time first.", path: ["endTime"] };

const activityFields = z.object({
  tripId: z.string().min(1),
  /** Absent means the pool — an idea with no day yet. */
  dayId: z.string().min(1).optional().or(z.literal("")),
  /** The only required field on an activity (PRD F4). */
  title: z.string().trim().min(1, "Give it a title.").max(120, "Too long."),
  startTime: timeField,
  /** Nullable on purpose: "19:00 dinner" with no end is a complete answer. */
  endTime: timeField,
  category: z.enum(CATEGORIES).optional().or(z.literal("")),
  notes: z.string().trim().max(1000).optional(),
});

const createActivitySchema = activityFields.refine(endNeedsStart, END_NEEDS_START);

/** Empty form fields are absent values, not empty strings, in SQL. */
function orNull(value: string | undefined) {
  return value ? value : null;
}

export async function createActivity(
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  const parsed = parseForm(createActivitySchema, formData);
  if (!parsed.success) return parsed.state;

  const auth = await requireTripRole(parsed.data.tripId, ["owner", "editor"]);
  if (!auth.ok) return auth.state;

  const supabase = await createClient();
  const dayId = orNull(parsed.data.dayId);

  // Append to the end of the container — the day, or the pool when dayId is
  // absent. Two people adding at once can land on the same sort_order; the
  // timeline stays deterministic because the comparator falls back to
  // start_time first, and the next drag renumbers the container anyway.
  const lastQuery = supabase
    .from("activities")
    .select("sort_order")
    .order("sort_order", { ascending: false })
    .limit(1);
  const { data: last } = await (dayId
    ? lastQuery.eq("day_id", dayId)
    : lastQuery.eq("trip_id", parsed.data.tripId).is("day_id", null)
  ).maybeSingle();

  const { error } = await supabase.from("activities").insert({
    day_id: dayId,
    trip_id: parsed.data.tripId,
    title: parsed.data.title,
    start_time: orNull(parsed.data.startTime),
    end_time: orNull(parsed.data.endTime),
    category: orNull(parsed.data.category),
    notes: orNull(parsed.data.notes),
    // status defaults to 'idea' in SQL (PRD F4 AC3) — not restated here.
    sort_order: (last?.sort_order ?? -1) + 1,
    created_by: auth.userId,
  });

  if (error) return actionFailed("createActivity", error);

  revalidatePath(`/trips/${parsed.data.tripId}/timeline`);
  return { ok: true, message: `Added ${parsed.data.title}.` };
}

const updateActivitySchema = activityFields
  .extend({ activityId: z.string().min(1) })
  .refine(endNeedsStart, END_NEEDS_START);

export async function updateActivity(
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  const parsed = parseForm(updateActivitySchema, formData);
  if (!parsed.success) return parsed.state;

  const auth = await requireTripRole(parsed.data.tripId, ["owner", "editor"]);
  if (!auth.ok) return auth.state;

  const supabase = await createClient();

  // day_id is deliberately not updatable here — moving between days is
  // moveActivity, which also has to renumber the destination.
  const { error } = await supabase
    .from("activities")
    .update({
      title: parsed.data.title,
      start_time: orNull(parsed.data.startTime),
      end_time: orNull(parsed.data.endTime),
      category: orNull(parsed.data.category),
      notes: orNull(parsed.data.notes),
    })
    .eq("id", parsed.data.activityId);

  if (error) return actionFailed("updateActivity", error);

  revalidatePath(`/trips/${parsed.data.tripId}/timeline`);
  return { ok: true, message: "Activity updated." };
}

const activityRefSchema = z.object({
  tripId: z.string().min(1),
  activityId: z.string().min(1),
});

export async function deleteActivity(
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  const parsed = parseForm(activityRefSchema, formData);
  if (!parsed.success) return parsed.state;

  const auth = await requireTripRole(parsed.data.tripId, ["owner", "editor"]);
  if (!auth.ok) return auth.state;

  const supabase = await createClient();
  const { error } = await supabase
    .from("activities")
    .delete()
    .eq("id", parsed.data.activityId);

  if (error) return actionFailed("deleteActivity", error);

  revalidatePath(`/trips/${parsed.data.tripId}/timeline`);
  return { ok: true, message: "Activity removed." };
}

const setStatusSchema = activityRefSchema.extend({
  status: z.enum(STATUSES),
});

export async function setActivityStatus(
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  const parsed = parseForm(setStatusSchema, formData);
  if (!parsed.success) return parsed.state;

  const auth = await requireTripRole(parsed.data.tripId, ["owner", "editor"]);
  if (!auth.ok) return auth.state;

  const supabase = await createClient();
  const { error } = await supabase
    .from("activities")
    .update({ status: parsed.data.status })
    .eq("id", parsed.data.activityId);

  if (error) return actionFailed("setActivityStatus", error);

  revalidatePath(`/trips/${parsed.data.tripId}/timeline`);
  return { ok: true, message: `Marked ${parsed.data.status}.` };
}

const setTimeSchema = activityRefSchema
  .extend({ startTime: timeField, endTime: timeField })
  .refine(endNeedsStart, END_NEEDS_START);

/**
 * Set or clear when an activity happens.
 *
 * Its own action rather than a trip through updateActivity, for the same
 * reason setActivityStatus is: this is the high-frequency edit in the plan-
 * then-schedule flow, and posting the title back alongside it would let a
 * stale form overwrite a rename someone else just made.
 */
export async function setActivityTime(
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  const parsed = parseForm(setTimeSchema, formData);
  if (!parsed.success) return parsed.state;

  const auth = await requireTripRole(parsed.data.tripId, ["owner", "editor"]);
  if (!auth.ok) return auth.state;

  const supabase = await createClient();
  const start = orNull(parsed.data.startTime);

  const { error } = await supabase
    .from("activities")
    .update({
      start_time: start,
      // Clearing the start clears the end with it. SQL refuses an end with no
      // beginning, and keeping a stale one would strand a time nobody can see.
      end_time: start ? orNull(parsed.data.endTime) : null,
    })
    .eq("id", parsed.data.activityId);

  if (error) return actionFailed("setActivityTime", error);

  revalidatePath(`/trips/${parsed.data.tripId}/timeline`);
  return { ok: true, message: start ? "Time set." : "Time cleared." };
}

/**
 * Drag and drop target (UC-18).
 *
 * Called with the destination day and the new position. Concurrent reorders
 * are last-write-wins on sort_order, by design — a dropped card should never
 * block on a conflict dialog.
 *
 * The one action here taking an object rather than a FormData: a drop has no
 * form behind it. It is validated all the same — a server action is a public
 * endpoint whatever calls it, and `toIndex` reaches a SQL function.
 */
const moveFields = z.object({
  tripId: z.string().min(1),
  activityId: z.string().min(1),
  /** null moves the card into the pool — no day yet. */
  toDayId: z.string().min(1).nullable(),
  toIndex: z.number().int().min(0),
});

export async function moveActivity(input: {
  tripId: string;
  activityId: string;
  toDayId: string | null;
  toIndex: number;
}): Promise<FormState> {
  const parsed = moveFields.safeParse(input);
  if (!parsed.success) return actionFailed("moveActivity", parsed.error);

  const auth = await requireTripRole(parsed.data.tripId, ["owner", "editor"]);
  if (!auth.ok) return auth.state;

  const supabase = await createClient();

  // One RPC: setting day_id and renumbering the destination have to be a
  // single transaction, or a failure between them strands the card in a day
  // whose ordering no longer includes it.
  const { error } = await supabase.rpc("move_activity", {
    p_activity_id: parsed.data.activityId,
    // A null day returns the card to the unscheduled pool, which
    // move_activity handles explicitly (20260729090000). The generated types
    // say `string` because every Postgres function argument is nullable and
    // the generator has no way to say so — the cast is the type being wrong,
    // not the call.
    p_to_day_id: parsed.data.toDayId as string,
    p_to_index: parsed.data.toIndex,
  });

  if (error) return actionFailed("moveActivity", error);

  revalidatePath(`/trips/${parsed.data.tripId}/timeline`);
  return { ok: true };
}
