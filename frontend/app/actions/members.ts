"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";

import { requireTripRole } from "@/lib/auth/guard";
import { createClient } from "@/lib/supabase/server";
import { actionFailed, parseForm, type FormState } from "@/lib/forms";

/**
 * Member mutations (F3 / UC-09 – UC-13).
 *
 * Two rules here are enforced by the trip_members_guard trigger in the
 * migration, not by RLS — RLS cannot restrict individual columns, so a member
 * updating their own row could otherwise promote themselves (PRD F3 AC7).
 *
 * A third rule has no database equivalent and lives here: the organizer's own
 * membership row is off limits. "Owners can manage members" is a FOR ALL
 * policy, so Postgres would happily let an organizer demote or delete
 * themselves and leave the trip with an owner_id pointing at a non-member.
 */

const memberRefSchema = z.object({
  tripId: z.string().min(1),
  memberId: z.string().min(1),
});

const updateRoleSchema = memberRefSchema.extend({
  role: z.enum(["editor", "viewer"]),
});

const OWN_ROW_BLOCKED: FormState = {
  ok: false,
  error:
    "A trip always needs an organizer, so your own row can't be changed here.",
};

/** The target member, or null when it isn't on this trip. */
async function readMember(tripId: string, memberId: string) {
  const supabase = await createClient();
  const { data } = await supabase
    .from("trip_members")
    .select("id, role")
    .eq("id", memberId)
    .eq("trip_id", tripId)
    .maybeSingle();
  return data;
}

export async function updateMemberRole(
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  const parsed = parseForm(updateRoleSchema, formData);
  if (!parsed.success) return parsed.state;

  const auth = await requireTripRole(parsed.data.tripId, ["owner"]);
  if (!auth.ok) return auth.state;

  const target = await readMember(parsed.data.tripId, parsed.data.memberId);
  if (!target) return actionFailed("updateMemberRole/read", "member not found");
  if (target.role === "owner") return OWN_ROW_BLOCKED;

  const supabase = await createClient();
  const { error } = await supabase
    .from("trip_members")
    .update({ role: parsed.data.role })
    .eq("id", parsed.data.memberId);

  if (error) return actionFailed("updateMemberRole", error);

  revalidatePath(`/trips/${parsed.data.tripId}/members`);
  return { ok: true, message: "Role updated." };
}

export async function removeMember(
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  const parsed = parseForm(memberRefSchema, formData);
  if (!parsed.success) return parsed.state;

  const auth = await requireTripRole(parsed.data.tripId, ["owner"]);
  if (!auth.ok) return auth.state;

  const target = await readMember(parsed.data.tripId, parsed.data.memberId);
  if (!target) return actionFailed("removeMember/read", "member not found");
  if (target.role === "owner") return OWN_ROW_BLOCKED;

  // Money references users, not trip_members, so removing someone preserves
  // their expenses and balances (docs/03-Architecture.md §5.1).
  const supabase = await createClient();
  const { error } = await supabase
    .from("trip_members")
    .delete()
    .eq("id", parsed.data.memberId);

  if (error) return actionFailed("removeMember", error);

  revalidatePath(`/trips/${parsed.data.tripId}/members`);
  return { ok: true, message: "Member removed." };
}

// No "unanswered" here on purpose: the column is nullable so a member can
// start without an answer, but answering is one-way — there is nothing useful
// in letting someone take their answer back.
const attendanceSchema = z.object({
  tripId: z.string().min(1),
  attendance: z.enum(["going", "maybe", "no"]),
});

/** Anyone can set their own attendance, including viewers. */
export async function setAttendance(
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  const parsed = parseForm(attendanceSchema, formData);
  if (!parsed.success) return parsed.state;

  const auth = await requireTripRole(parsed.data.tripId, [
    "owner",
    "editor",
    "viewer",
  ]);
  if (!auth.ok) return auth.state;

  // Addressed by (trip_id, user_id) rather than by row id: this is the one
  // member mutation that is about yourself, and the guard trigger lets
  // attendance through on that path while still blocking role.
  const supabase = await createClient();
  const { error } = await supabase
    .from("trip_members")
    .update({ attendance: parsed.data.attendance })
    .eq("trip_id", parsed.data.tripId)
    .eq("user_id", auth.userId);

  if (error) return actionFailed("setAttendance", error);

  revalidatePath(`/trips/${parsed.data.tripId}/members`);
  // Overview counts how many people have not answered, so it goes stale too.
  revalidatePath(`/trips/${parsed.data.tripId}`);
  return { ok: true, message: "Attendance updated." };
}

const leaveSchema = z.object({ tripId: z.string().min(1) });

export async function leaveTrip(
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  const parsed = parseForm(leaveSchema, formData);
  if (!parsed.success) return parsed.state;

  const auth = await requireTripRole(parsed.data.tripId, ["editor", "viewer"]);
  if (!auth.ok) {
    // The organizer deletes the trip instead of leaving it — a trip always
    // has exactly one owner (PRD §2 note 2).
    return {
      ok: false,
      error:
        "A trip always needs an organizer. Delete the trip in Settings instead.",
    };
  }

  const supabase = await createClient();
  const { error } = await supabase
    .from("trip_members")
    .delete()
    .eq("trip_id", parsed.data.tripId)
    .eq("user_id", auth.userId);

  if (error) return actionFailed("leaveTrip", error);

  revalidatePath("/dashboard");
  redirect("/dashboard");
}
