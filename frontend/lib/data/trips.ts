import { notFound } from "next/navigation";

import type { TripRole } from "@/lib/auth/roles";
import { createClient } from "@/lib/supabase/server";
import { describeCause } from "@/lib/forms";
import type { DayWithActivities, TripContext, TripSummary } from "@/lib/data/types";

/**
 * Trip reads.
 *
 * None of these filter by user id. RLS already scopes every one of these tables
 * to the caller's trips — adding `where user_id = ...` on top would be a second
 * copy of a rule that lives in Postgres, and the copy is the one that rots.
 */

/** Trips the signed-in user is a member of, soonest first. */
export async function listTrips(): Promise<TripSummary[]> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return [];

  // Two queries rather than one: the viewer's own role needs the roster
  // filtered to them, while memberCount needs it unfiltered, and asking
  // PostgREST for both in one embed makes the join ambiguous.
  const [{ data: trips, error }, { data: memberships }] = await Promise.all([
    supabase
      .from("trips")
      .select("*, days(count), trip_members(count)")
      .order("start_date", { ascending: true, nullsFirst: false }),
    supabase.from("trip_members").select("trip_id, role").eq("user_id", user.id),
  ]);

  // RLS returns an empty set for trips that aren't yours, so "no rows" is the
  // normal case and must stay silent. An `error` is different: a broken policy
  // would otherwise render as an innocent-looking empty dashboard.
  if (error) console.error("[data:listTrips]", describeCause(error));
  if (!trips) return [];

  const roleByTrip = new Map(
    (memberships ?? []).map((m) => [m.trip_id, m.role as TripRole]),
  );

  return trips.map(({ days, trip_members, ...trip }) => ({
    ...trip,
    role: roleByTrip.get(trip.id) ?? "viewer",
    memberCount: trip_members[0]?.count ?? 0,
    dayCount: days[0]?.count ?? 0,
  }));
}

/**
 * A trip plus the viewer's role and the roster.
 *
 * Calls notFound() when the trip does not exist *or* the viewer is not a
 * member — a denial should be invisible, not a 403 that confirms the trip is
 * real (docs/03-Architecture.md §5).
 */
export async function getTripContext(tripId: string): Promise<TripContext> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) notFound();

  const [{ data: trip, error: tripError }, { data: members, error: memberError }] =
    await Promise.all([
      supabase.from("trips").select("*").eq("id", tripId).maybeSingle(),
      supabase
        .from("trip_members")
        .select("*, user:users(*)")
        .eq("trip_id", tripId)
        .order("created_at", { ascending: true }),
    ]);

  // Same reasoning as listTrips: an empty result is a legitimate denial, an
  // error is a defect, and the 404 below hides both without this line.
  if (tripError || memberError) {
    console.error("[data:getTripContext]", describeCause(tripError ?? memberError));
  }

  // Both come back empty for a non-member, because both are behind
  // private.is_trip_member() — so this one branch covers "no such trip",
  // "not a member" and a malformed id alike.
  const mine = members?.find((m) => m.user_id === user.id);
  if (!trip || !members || !mine) notFound();

  return {
    trip,
    role: mine.role as TripRole,
    members,
  };
}

/**
 * The trip's days with their activities, ready for the rail.
 *
 * Sort order matches PRD F4: timed activities first in clock order, then
 * untimed ones by their stored sort_order.
 */
export async function getTripDays(tripId: string): Promise<DayWithActivities[]> {
  const supabase = await createClient();

  const { data, error } = await supabase
    .from("days")
    .select("*, activities(*)")
    .eq("trip_id", tripId)
    .order("date", { ascending: true });

  if (error) console.error("[data:getTripDays]", describeCause(error));

  return (data ?? []).map((day) => ({
    ...day,
    activities: day.activities.slice().sort(compareActivities),
  }));
}

/**
 * Timed before untimed; then clock time; then sort_order.
 *
 * public.move_activity() renumbers sort_order in this exact order, so a card
 * dropped at index N here is the row that ends up at index N there.
 */
export function compareActivities(
  a: { start_time: string | null; sort_order: number },
  b: { start_time: string | null; sort_order: number },
): number {
  if (a.start_time && b.start_time) {
    return a.start_time.localeCompare(b.start_time) || a.sort_order - b.sort_order;
  }
  if (a.start_time) return -1;
  if (b.start_time) return 1;
  return a.sort_order - b.sort_order;
}
