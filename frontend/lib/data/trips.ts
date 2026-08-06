import { cache } from "react";
import { notFound } from "next/navigation";

import type { TripRole } from "@/lib/auth/roles";
import { getUser } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { describeCause } from "@/lib/forms";
import { compareActivities } from "@/lib/timeline/reorder";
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
  const user = await getUser();
  if (!user) return [];

  const supabase = await createClient();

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
 * The read behind getTripContext, wrapped in React's `cache()` so the layout
 * and the page it wraps share one result. Both call it on every trip screen,
 * and before this they each issued the same two queries.
 */
const loadTripContext = cache(async function loadTripContext(
  tripId: string,
): Promise<TripContext | null> {
  const user = await getUser();
  if (!user) return null;

  const supabase = await createClient();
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
  if (!trip || !members || !mine) return null;

  return {
    trip,
    role: mine.role as TripRole,
    members,
  };
});

/**
 * A trip plus the viewer's role and the roster, or a 404.
 *
 * A denial should be invisible, not a 403 that confirms the trip is real
 * (docs/03-Architecture.md §5).
 *
 * The trip layout calls this, and the 404 boundary it lands on is
 * app/trips/not-found.tsx rather than app/trips/[tripId]/not-found.tsx.
 * `notFound()` thrown by a layout is not caught by that layout's own sibling
 * boundary, so the file has to sit one segment up. Gating in a page instead
 * would reach the sibling boundary but answer **200**: the layout above it
 * renders first and commits the response before the page ever throws.
 */
export async function getTripContext(tripId: string): Promise<TripContext> {
  const context = await loadTripContext(tripId);
  if (!context) notFound();
  return context;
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
 * Every activity on the trip, as a flat list of id and title.
 *
 * For the budget, which needs to name the outing an expense belongs to and to
 * offer the list when somebody wants to change it. Scheduled and unscheduled
 * together — a cost can perfectly well attach to an idea nobody has dated yet,
 * and `activities.day_id` being nullable is exactly that case.
 *
 * Ordered the way the timeline reads: dated first, oldest first, then the pool.
 */
export async function listTripActivities(
  tripId: string,
): Promise<{ id: string; title: string }[]> {
  const supabase = await createClient();

  const { data, error } = await supabase
    .from("activities")
    .select("id, title, day:days(date), start_time, sort_order")
    .eq("trip_id", tripId)
    .order("sort_order", { ascending: true });

  if (error) console.error("[data:listTripActivities]", describeCause(error));

  return (data ?? []).map((activity) => ({
    id: activity.id,
    title: activity.title,
  }));
}

/**
 * Activities not yet assigned to a Day — the pool a card sits in before it's
 * dragged onto one.
 *
 * Sorted exactly like a day, because a pool card may carry a time: noting "the
 * 09:00 tour" before deciding which morning is a normal way to use this. The
 * ordering has to match compareActivities() or the optimistic paint after a
 * drop would disagree with the next read.
 */
export async function getUnscheduledActivities(
  tripId: string,
): Promise<DayWithActivities["activities"]> {
  const supabase = await createClient();

  const { data, error } = await supabase
    .from("activities")
    .select("*")
    .eq("trip_id", tripId)
    .is("day_id", null)
    .order("start_time", { ascending: true, nullsFirst: false })
    .order("sort_order", { ascending: true });

  if (error) console.error("[data:getUnscheduledActivities]", describeCause(error));

  return data ?? [];
}

/**
 * compareActivities lives in lib/timeline/reorder.ts, not here.
 *
 * The rail has to sort optimistically in the browser after a drop, and this
 * module holds a Supabase client — so the comparator moved somewhere both
 * sides can import. Re-exported because the ordering is a property of a day's
 * reads as much as of a drag.
 */
export { compareActivities } from "@/lib/timeline/reorder";
