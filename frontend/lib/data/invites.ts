import { createClient } from "@/lib/supabase/server";
import { describeCause } from "@/lib/forms";
import type { InviteWithState } from "@/lib/data/types";
import type { Tables } from "@/types/database";

/** Invite reads. Organizer-only in RLS; the roster page gates the UI to match. */

export async function listInvites(tripId: string): Promise<InviteWithState[]> {
  const supabase = await createClient();

  // No role check here: trip_invites has a single owner-only policy, so a
  // non-organizer gets an empty list rather than a denial.
  const { data, error } = await supabase
    .from("trip_invites")
    .select("*")
    .eq("trip_id", tripId)
    .order("created_at", { ascending: false });

  if (error) console.error("[data:listInvites]", describeCause(error));

  return (data ?? []).map(withState);
}

/** Derive the single state an invite is in, so no caller re-implements it. */
export function withState(invite: Tables<"trip_invites">): InviteWithState {
  if (invite.revoked_at) return { ...invite, state: "revoked" };
  if (invite.expires_at && new Date(invite.expires_at) < new Date()) {
    return { ...invite, state: "expired" };
  }
  return { ...invite, state: "live" };
}

/** What the landing page knows about a trip it may not be allowed to read. */
export type InvitePreview = Pick<
  Tables<"trips">,
  "id" | "name" | "destination" | "start_date" | "end_date"
>;

export type InviteLanding =
  | { outcome: "ok"; trip: InvitePreview; role: string }
  | { outcome: "already-member"; trip: InvitePreview }
  | { outcome: "revoked" }
  | { outcome: "expired" }
  | { outcome: "unknown" };

/**
 * What /join/[token] should show before the person accepts.
 *
 * A token is not a membership, so this read cannot go through the normal
 * members-only policies. public.preview_invite() is SECURITY DEFINER for
 * exactly that reason, and returns only the name, destination and dates —
 * never the roster, the timeline or who owns the trip.
 */
export async function getInviteLanding(token: string): Promise<InviteLanding> {
  const supabase = await createClient();

  const { data, error } = await supabase
    .rpc("preview_invite", { p_token: token })
    .maybeSingle();

  if (error) {
    console.error("[data:getInviteLanding]", describeCause(error));
    return { outcome: "unknown" };
  }

  if (!data || data.outcome === "unknown") return { outcome: "unknown" };
  if (data.outcome === "revoked") return { outcome: "revoked" };
  if (data.outcome === "expired") return { outcome: "expired" };

  const trip: InvitePreview = {
    id: data.trip_id!,
    name: data.name!,
    destination: data.destination,
    start_date: data.start_date,
    end_date: data.end_date,
  };

  return data.outcome === "already-member"
    ? { outcome: "already-member", trip }
    : { outcome: "ok", trip, role: data.role! };
}
