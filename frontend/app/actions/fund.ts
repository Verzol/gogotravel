"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { requireOpenBudget, requireTripRole } from "@/lib/auth/guard";
import { createClient } from "@/lib/supabase/server";
import { parseAmountToCents } from "@/lib/format";
import { actionFailed, parseForm, type FormState } from "@/lib/forms";

/**
 * The common fund (F6).
 *
 * A contribution is not an expense: nothing was bought, and it has no shares.
 * It is one half of a transfer — you are out the money and the pot owes it back
 * — which is why lib/data/expenses.ts can fold it into the same balance map
 * without any arithmetic of its own.
 *
 * Two product rules live here, per §5.0. RLS answers only "are you on this
 * trip":
 *
 * - **Recording one:** the organizer, for anybody; anyone else, for themselves.
 *   Whoever is holding the money is usually the one writing these down, and
 *   they are typically writing down what *other* people handed them.
 * - **Removing one:** the organizer, or whoever recorded it. A contribution
 *   somebody else logged about you is not yours to delete — it is a claim about
 *   money that changed hands, and the fix for a wrong one is a conversation.
 */

const NOT_YOURS: FormState = {
  ok: false,
  error: "Only the organizer, or whoever recorded it, can change a contribution.",
};

const contributionSchema = z.object({
  tripId: z.string().min(1),
  userId: z.string().min(1, "Who put this in?"),
  amount: z.string().trim().min(1, "How much went in?"),
  note: z.string().trim().max(120, "Keep the note short.").optional(),
  paidOn: z.string().optional(),
});

export async function recordContribution(
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  const parsed = parseForm(contributionSchema, formData);
  if (!parsed.success) return parsed.state;

  const auth = await requireTripRole(parsed.data.tripId, ["owner", "editor", "viewer"]);
  if (!auth.ok) return auth.state;

  const open = await requireOpenBudget(parsed.data.tripId);
  if (!open.ok) return open.state;

  if (auth.role !== "owner" && parsed.data.userId !== auth.userId) {
    return {
      ok: false,
      error: "Only the organizer can record what someone else put in.",
    };
  }

  const amountCents = parseAmountToCents(parsed.data.amount);
  if (amountCents === null || amountCents <= 0) {
    return {
      ok: false,
      error: "Check the highlighted fields.",
      fieldErrors: { amount: "Give an amount greater than zero." },
    };
  }

  const supabase = await createClient();

  // Copied from the trip rather than posted, the same as an expense: one
  // currency per trip is today's rule and a form field would be a second place
  // for it to be wrong.
  const { data: trip } = await supabase
    .from("trips")
    .select("currency")
    .eq("id", parsed.data.tripId)
    .maybeSingle();

  const { error } = await supabase.from("fund_contributions").insert({
    trip_id: parsed.data.tripId,
    user_id: parsed.data.userId,
    amount_cents: amountCents,
    currency: trip?.currency ?? "USD",
    note: parsed.data.note || null,
    paid_on: parsed.data.paidOn || null,
    created_by: auth.userId,
  });

  if (error) return actionFailed("recordContribution", error);

  revalidatePath(`/trips/${parsed.data.tripId}/budget`);
  return { ok: true, message: "Added to the fund." };
}

const deleteContributionSchema = z.object({
  tripId: z.string().min(1),
  contributionId: z.string().min(1),
});

export async function deleteContribution(
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  const parsed = parseForm(deleteContributionSchema, formData);
  if (!parsed.success) return parsed.state;

  const auth = await requireTripRole(parsed.data.tripId, ["owner", "editor", "viewer"]);
  if (!auth.ok) return auth.state;

  const open = await requireOpenBudget(parsed.data.tripId);
  if (!open.ok) return open.state;

  const supabase = await createClient();
  const { data: existing } = await supabase
    .from("fund_contributions")
    .select("id, created_by")
    .eq("id", parsed.data.contributionId)
    .eq("trip_id", parsed.data.tripId)
    .maybeSingle();

  if (!existing) return actionFailed("deleteContribution/read", "contribution not found");
  if (auth.role !== "owner" && existing.created_by !== auth.userId) return NOT_YOURS;

  const { error } = await supabase
    .from("fund_contributions")
    .delete()
    .eq("id", parsed.data.contributionId);

  if (error) return actionFailed("deleteContribution", error);

  revalidatePath(`/trips/${parsed.data.tripId}/budget`);
  return { ok: true, message: "Contribution removed." };
}
