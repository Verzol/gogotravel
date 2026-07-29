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
 * Activities reach their trip only through `day_id`, which is why every action
 * takes an explicit tripId for the role check — see private.day_trip_id() in
 * the migration for how RLS makes the same hop. The tripId is only ever used to
 * decide permission; the writes below address rows by their own id, so a
 * mismatched tripId cannot redirect a write somewhere else.
 */

const STATUSES = ["idea", "maybe", "confirmed"] as const;

const activityFields = z.object({
  tripId: z.string().min(1),
  dayId: z.string().min(1),
  /** The only required field on an activity (PRD F4). */
  title: z.string().trim().min(1, "Give it a title.").max(120, "Too long."),
  startTime: z
    .string()
    .regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use HH:MM.")
    .optional()
    .or(z.literal("")),
  category: z.enum(CATEGORIES).optional().or(z.literal("")),
  notes: z.string().trim().max(1000).optional(),
});

/** Empty form fields are absent values, not empty strings, in SQL. */
function orNull(value: string | undefined) {
  return value ? value : null;
}

export async function createActivity(
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  const parsed = parseForm(activityFields, formData);
  if (!parsed.success) return parsed.state;

  const auth = await requireTripRole(parsed.data.tripId, ["owner", "editor"]);
  if (!auth.ok) return auth.state;

  const supabase = await createClient();

  // Append to the end of the day. Two people adding at once can land on the
  // same sort_order; the timeline stays deterministic because the comparator
  // falls back to start_time first, and the next drag renumbers the day anyway.
  const { data: last } = await supabase
    .from("activities")
    .select("sort_order")
    .eq("day_id", parsed.data.dayId)
    .order("sort_order", { ascending: false })
    .limit(1)
    .maybeSingle();

  const { error } = await supabase.from("activities").insert({
    day_id: parsed.data.dayId,
    title: parsed.data.title,
    start_time: orNull(parsed.data.startTime),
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

const updateActivitySchema = activityFields.extend({
  activityId: z.string().min(1),
});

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
  toDayId: z.string().min(1),
  toIndex: z.number().int().min(0),
});

export async function moveActivity(input: {
  tripId: string;
  activityId: string;
  toDayId: string;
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
    p_to_day_id: parsed.data.toDayId,
    p_to_index: parsed.data.toIndex,
  });

  if (error) return actionFailed("moveActivity", error);

  revalidatePath(`/trips/${parsed.data.tripId}/timeline`);
  return { ok: true };
}
