import type { TripRole } from "@/lib/auth/roles";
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
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, state: NOT_SIGNED_IN };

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

/** Require a signed-in user, with no trip scope. */
export async function requireSignedIn(): Promise<
  { ok: true; userId: string } | { ok: false; state: FormState }
> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, state: NOT_SIGNED_IN };
  return { ok: true, userId: user.id };
}
