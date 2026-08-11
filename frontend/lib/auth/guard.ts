import type { TripRole } from "@/lib/auth/roles";
import { getUser } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import type { FormState } from "@/lib/forms";

/**
 * Server-side authorization guard for actions.
 *
 * This is the second of two gates, not the only one. RLS in
 * supabase/migrations/ is what actually stops a write; this exists so a
 * blocked action returns a sentence a person can read instead of an empty
 * result set (PRD §6: "blocked actions explain why in plain language").
 */

export type Guard =
  | { ok: true; userId: string; role: TripRole }
  | { ok: false; state: FormState };

const NOT_SIGNED_IN: FormState = {
  ok: false,
  error: "Your session expired. Sign in and try again.",
};

const NOT_ALLOWED: FormState = {
  ok: false,
  error: "You don't have permission to do that on this trip.",
};

/** Require a signed-in user holding one of `roles` on `tripId`. */
export async function requireTripRole(
  tripId: string,
  roles: TripRole[],
): Promise<Guard> {
  const user = await getUser();
  if (!user) return { ok: false, state: NOT_SIGNED_IN };

  const supabase = await createClient();

  // A non-member gets no row back rather than an error — the roster is
  // members-only in RLS, so "not a member" and "no such trip" are the same
  // answer here, which is the point.
  const { data } = await supabase
    .from("trip_members")
    .select("role")
    .eq("trip_id", tripId)
    .eq("user_id", user.id)
    .maybeSingle();

  if (!data) return { ok: false, state: NOT_ALLOWED };

  const role = data.role as TripRole;
  if (!roles.includes(role)) return { ok: false, state: NOT_ALLOWED };

  return { ok: true, userId: user.id, role };
}

/**
 * Require that this trip's book has not been closed.
 *
 * Called by every money action after its role check and before its write. It is
 * the readable half of the rule: the trigger in
 * 20260807090000_trip_budget_closed.sql is what actually holds — including for
 * a member writing straight to PostgREST — and this exists so a person who
 * clicks "Add to fund" on a closed trip gets a sentence instead of a raised
 * exception from Postgres (PRD §6).
 *
 * Deliberately not part of `requireTripRole`: reading a trip is fine on a
 * closed book, and so is *reopening* one, so a guard that refused everything
 * would have to be argued around in the one action that must not have it.
 */
export async function requireOpenBudget(
  tripId: string,
): Promise<{ ok: true } | { ok: false; state: FormState }> {
  const supabase = await createClient();
  const { data } = await supabase
    .from("trips")
    .select("budget_closed_at")
    .eq("id", tripId)
    .maybeSingle();

  // No row is not this guard's problem — the caller's role check has already
  // failed by then, and answering "closed" for a trip that does not exist would
  // be a worse sentence than the one they are about to get.
  // `?? null` rather than the column straight: on a database that has not had
  // 20260807090000 applied the property is absent, and undefined must read as
  // "open" rather than as a truthy timestamp.
  if (!data || (data.budget_closed_at ?? null) === null) return { ok: true };

  return { ok: false, state: BUDGET_CLOSED };
}

const BUDGET_CLOSED: FormState = {
  ok: false,
  error:
    "This trip's budget is closed. The organizer can reopen it if something still needs changing.",
};

/** Require a signed-in user, with no trip scope. */
export async function requireSignedIn(): Promise<
  { ok: true; userId: string } | { ok: false; state: FormState }
> {
  const user = await getUser();
  if (!user) return { ok: false, state: NOT_SIGNED_IN };
  return { ok: true, userId: user.id };
}
