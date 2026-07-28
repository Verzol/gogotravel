"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";

import { requireSignedIn, requireTripRole } from "@/lib/auth/guard";
import { createClient } from "@/lib/supabase/server";
import { nightCount, pluralize } from "@/lib/format";
import { actionFailed, parseForm, type FormState } from "@/lib/forms";

/**
 * Trip mutations (F2 / UC-03 – UC-06).
 *
 * Creating and editing a trip both touch more than one table, so both go
 * through an RPC (public.create_trip, public.update_trip) — three separate
 * PostgREST calls would leave an orphan trip behind when the second one fails.
 */

/** Destination and dates are nullable in SQL but required by PRD F2. */
const tripFields = z.object({
  name: z.string().trim().min(1, "Give the trip a name.").max(80, "Too long."),
  destination: z.string().trim().min(1, "Where are you going?").max(120),
  startDate: z.string().min(1, "Pick a start date."),
  endDate: z.string().min(1, "Pick an end date."),
  currency: z.string().trim().length(3, "Use a 3-letter currency code."),
  description: z.string().trim().max(500).optional(),
});

/** ISO date strings compare correctly as strings, so no parsing is needed. */
const endNotBeforeStart = {
  check: (v: { startDate: string; endDate: string }) => v.startDate <= v.endDate,
  message: "The end date can't come before the start date.",
  path: ["endDate"] as const,
};

/**
 * Mirrors the ceiling in create_trip()/update_trip(). One day row is written
 * per date, so without this a mistyped year inserts tens of thousands of rows.
 * Checked here as well as in Postgres so the person gets this sentence back
 * rather than a generic failure.
 */
const withinAYear = {
  check: (v: { startDate: string; endDate: string }) =>
    (nightCount(v.startDate, v.endDate) ?? 0) <= 365,
  message: "A trip can't be longer than a year.",
  path: ["endDate"] as const,
};

/** Both range rules, applied to whichever schema needs them. */
function withRangeRules<T extends z.ZodType<{ startDate: string; endDate: string }>>(
  schema: T,
) {
  return schema
    .refine(endNotBeforeStart.check, {
      message: endNotBeforeStart.message,
      path: [...endNotBeforeStart.path],
    })
    .refine(withinAYear.check, {
      message: withinAYear.message,
      path: [...withinAYear.path],
    });
}

const tripSchema = withRangeRules(tripFields);

export async function createTrip(
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  const auth = await requireSignedIn();
  if (!auth.ok) return auth.state;

  const parsed = parseForm(tripSchema, formData);
  if (!parsed.success) return parsed.state;

  const supabase = await createClient();
  const { data: tripId, error } = await supabase.rpc("create_trip", {
    p_name: parsed.data.name,
    p_destination: parsed.data.destination,
    p_start_date: parsed.data.startDate,
    p_end_date: parsed.data.endDate,
    p_currency: parsed.data.currency,
    // The parameter has a SQL default, so omitting it is how NULL gets sent —
    // which is what clearing the field should do.
    p_description: parsed.data.description || undefined,
  });

  if (error || !tripId) {
    return actionFailed("createTrip", error ?? "create_trip returned no id");
  }

  revalidatePath("/dashboard");
  // Straight into the thing they just made — the empty timeline is the next
  // step, not the dashboard they came from.
  redirect(`/trips/${tripId}/timeline`);
}

const updateTripSchema = withRangeRules(
  tripFields.extend({
    tripId: z.string().min(1),
    /** Present only on the second submit, after the warning below. */
    confirmDrop: z.literal("true").optional(),
  }),
);

export async function updateTrip(
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  const tripId = String(formData.get("tripId") ?? "");
  const auth = await requireTripRole(tripId, ["owner"]);
  if (!auth.ok) return auth.state;

  const parsed = parseForm(updateTripSchema, formData);
  if (!parsed.success) return parsed.state;

  const supabase = await createClient();

  // Shortening the range deletes the days outside it, and deleting a day
  // cascades its activities. Empty days go without asking; planned ones don't
  // (PRD F2 AC5).
  if (!parsed.data.confirmDrop) {
    const { data: risk, error: riskError } = await supabase
      .rpc("trip_days_at_risk", {
        p_trip_id: parsed.data.tripId,
        p_start_date: parsed.data.startDate,
        p_end_date: parsed.data.endDate,
      })
      .maybeSingle();

    if (riskError) return actionFailed("updateTrip/trip_days_at_risk", riskError);

    if (risk && risk.activity_count > 0) {
      return {
        ok: false,
        confirm: `These dates drop ${pluralize(risk.day_count, "day")} that still ${
          risk.day_count === 1 ? "has" : "have"
        } ${pluralize(risk.activity_count, "activity", "activities")} planned on ${
          risk.day_count === 1 ? "it" : "them"
        }. Saving removes ${risk.activity_count === 1 ? "it" : "them"} for everyone.`,
      };
    }
  }

  const { error } = await supabase.rpc("update_trip", {
    p_trip_id: parsed.data.tripId,
    p_name: parsed.data.name,
    p_destination: parsed.data.destination,
    p_start_date: parsed.data.startDate,
    p_end_date: parsed.data.endDate,
    p_currency: parsed.data.currency,
    // The parameter has a SQL default, so omitting it is how NULL gets sent —
    // which is what clearing the field should do.
    p_description: parsed.data.description || undefined,
  });

  if (error) return actionFailed("updateTrip", error);

  revalidatePath(`/trips/${tripId}`, "layout");
  revalidatePath("/dashboard");
  return { ok: true, message: "Trip updated." };
}

const deleteTripSchema = z.object({
  tripId: z.string().min(1),
  /** Typed confirmation — must match the trip name exactly (PRD F2 AC3). */
  confirmName: z.string(),
});

export async function deleteTrip(
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  const parsed = parseForm(deleteTripSchema, formData);
  if (!parsed.success) return parsed.state;

  const auth = await requireTripRole(parsed.data.tripId, ["owner"]);
  if (!auth.ok) return auth.state;

  const supabase = await createClient();

  // Compared against the stored name, not the hidden field the form posted —
  // otherwise the confirmation is only as strong as the client that sent it.
  const { data: trip } = await supabase
    .from("trips")
    .select("name")
    .eq("id", parsed.data.tripId)
    .maybeSingle();

  if (!trip) return actionFailed("deleteTrip/read", "trip not readable");

  if (parsed.data.confirmName.trim() !== trip.name.trim()) {
    return {
      ok: false,
      error: "That name doesn't match, so nothing was deleted.",
      fieldErrors: { confirmName: "Type the trip name exactly." },
    };
  }

  // Days, activities and memberships cascade. Deletion is permanent.
  const { error } = await supabase
    .from("trips")
    .delete()
    .eq("id", parsed.data.tripId);

  if (error) return actionFailed("deleteTrip", error);

  revalidatePath("/dashboard");
  return { ok: true, message: `Deleted ${trip.name}.` };
}
