"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";

import { requireSignedIn, requireTripRole } from "@/lib/auth/guard";
import { createClient } from "@/lib/supabase/server";
import { actionFailed, parseForm, type FormState } from "@/lib/forms";

/**
 * Invite mutations (F3 / UC-07, UC-08).
 *
 * Only the organizer can mint or revoke a link, and only `editor` or `viewer`
 * can be invited — the CHECK constraint on trip_invites.role excludes 'owner'.
 */

const createInviteSchema = z.object({
  tripId: z.string().min(1),
  role: z.enum(["editor", "viewer"]),
  /**
   * Empty means the link never expires. The `""` branch is load-bearing: the
   * "Never" option in the form posts an empty string, and `z.coerce.number()`
   * turns that into 0 and fails `.min(1)` rather than falling through to
   * `.optional()`, which only covers a missing key.
   */
  expiresInDays: z.union([
    z.literal(""),
    z.coerce.number().int().min(1, "Pick how long the link lasts.").max(365),
  ]).optional(),
});

const DAY_MS = 86_400_000;

export async function createInvite(
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  const parsed = parseForm(createInviteSchema, formData);
  if (!parsed.success) return parsed.state;

  const auth = await requireTripRole(parsed.data.tripId, ["owner"]);
  if (!auth.ok) return auth.state;

  const supabase = await createClient();

  // The token is left to gen_random_uuid() in the schema — never generated
  // here. It is the whole capability, so it should come from the database's
  // CSPRNG, not from application code.
  const { error } = await supabase.from("trip_invites").insert({
    trip_id: parsed.data.tripId,
    role: parsed.data.role,
    created_by: auth.userId,
    expires_at: parsed.data.expiresInDays
      ? new Date(Date.now() + parsed.data.expiresInDays * DAY_MS).toISOString()
      : null,
  });

  if (error) return actionFailed("createInvite", error);

  revalidatePath(`/trips/${parsed.data.tripId}/members`);
  return { ok: true, message: "Invite link created." };
}

const revokeInviteSchema = z.object({
  tripId: z.string().min(1),
  inviteId: z.string().min(1),
});

export async function revokeInvite(
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  const parsed = parseForm(revokeInviteSchema, formData);
  if (!parsed.success) return parsed.state;

  const auth = await requireTripRole(parsed.data.tripId, ["owner"]);
  if (!auth.ok) return auth.state;

  // Revoked rather than deleted, so a revoked link can say "this invite was
  // revoked" instead of the flat "not found" an unknown token gets.
  const supabase = await createClient();
  const { error } = await supabase
    .from("trip_invites")
    .update({ revoked_at: new Date().toISOString() })
    .eq("id", parsed.data.inviteId)
    .eq("trip_id", parsed.data.tripId);

  if (error) return actionFailed("revokeInvite", error);

  revalidatePath(`/trips/${parsed.data.tripId}/members`);
  return { ok: true, message: "Invite revoked." };
}

const acceptInviteSchema = z.object({
  token: z.string().uuid("That invite link isn't valid."),
});

/**
 * Accept an invite (UC-08).
 *
 * Wraps join_trip_by_invite(p_token), the SECURITY DEFINER RPC already in the
 * migration. A token is not a membership, so this is the only path that can
 * create a trip_members row for the caller — there is no INSERT policy.
 */
export async function acceptInvite(
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  const auth = await requireSignedIn();
  if (!auth.ok) return auth.state;

  const parsed = parseForm(acceptInviteSchema, formData);
  if (!parsed.success) return parsed.state;

  const supabase = await createClient();
  const { data: tripId, error } = await supabase.rpc("join_trip_by_invite", {
    p_token: parsed.data.token,
  });

  // The RPC raises for a revoked, expired or unknown token, and is a no-op for
  // someone who is already a member (PRD F3 AC3) — so a repeat accept lands
  // here as success and redirects like any other.
  if (error || !tripId) {
    if (error) console.error("[action:acceptInvite]", error);
    return {
      ok: false,
      error:
        "That invite link is no longer valid. Ask the organizer for a new one.",
    };
  }

  revalidatePath("/dashboard");
  redirect(`/trips/${tripId}/timeline`);
}
