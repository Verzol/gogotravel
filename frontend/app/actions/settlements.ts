"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { requireOpenBudget, requireTripRole } from "@/lib/auth/guard";
import { createClient } from "@/lib/supabase/server";
import { parseAmountToCents } from "@/lib/format";
import { FUND_ID } from "@/lib/settlement";
import { actionFailed, parseForm, type FormState } from "@/lib/forms";

/**
 * Recording that somebody actually paid somebody back (F6).
 *
 * The suggested settlement list is derived from the balances on every read, so
 * before this existed, handing over cash changed nothing: the same suggestion
 * was still on screen the next day and nobody could tell a transfer that had
 * happened from one that had not. A recorded transfer is two entries in the
 * balance map — the payer is that much less in debt, the receiver that much
 * less owed — and the suggestion disappears because the balances behind it
 * moved. Nothing here or in lib/settlement.ts knows what "paid off" means.
 *
 * Two product rules, per §5.0; RLS only answers "are you on this trip".
 *
 * - **Recording one:** either end of the transfer, or the organizer. Both
 *   parties were there, and the person who is owed is at least as likely to be
 *   the one who notices the money arrived. A transfer involving the fund is the
 *   organizer's, because the fund has no other end to speak for it.
 * - **Removing one:** the organizer, or whoever recorded it. A claim somebody
 *   else made about money changing hands is not yours to erase.
 */

const NOT_YOURS: FormState = {
  ok: false,
  error: "Only the organizer, or whoever recorded it, can remove a transfer.",
};

/**
 * Either side is a member id or the literal FUND_ID.
 *
 * The form posts one string per side rather than a party column and an id,
 * because on screen there is one dropdown per side and "The fund" is simply an
 * option in it. Splitting it back into the two columns the table wants happens
 * in `partyOf` below — the table keeps them apart so that neither column can
 * ever be read without the other.
 */
const settlementSchema = z.object({
  tripId: z.string().min(1),
  from: z.string().min(1, "Who paid?"),
  to: z.string().min(1, "Who did they pay?"),
  amount: z.string().trim().min(1, "How much changed hands?"),
  note: z.string().trim().max(120, "Keep the note short.").optional(),
  settledOn: z.string().optional(),
});

function partyOf(id: string): { party: "member" | "fund"; userId: string | null } {
  return id === FUND_ID
    ? { party: "fund", userId: null }
    : { party: "member", userId: id };
}

export async function recordSettlement(
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  const parsed = parseForm(settlementSchema, formData);
  if (!parsed.success) return parsed.state;

  const auth = await requireTripRole(parsed.data.tripId, ["owner", "editor", "viewer"]);
  if (!auth.ok) return auth.state;

  const open = await requireOpenBudget(parsed.data.tripId);
  if (!open.ok) return open.state;

  const from = partyOf(parsed.data.from);
  const to = partyOf(parsed.data.to);

  if (parsed.data.from === parsed.data.to) {
    return {
      ok: false,
      error: "A transfer needs two different sides.",
    };
  }

  // The database says the same thing in a CHECK, because a member writing
  // straight to PostgREST is possible by design (TC-E17). This is here so the
  // refusal is a sentence rather than a constraint name.
  const involved =
    parsed.data.from === auth.userId || parsed.data.to === auth.userId;
  if (auth.role !== "owner" && !involved) {
    return {
      ok: false,
      error: "Only the organizer can record a transfer you were not part of.",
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

  // Copied from the trip, not posted — same reason as an expense or a
  // contribution: one currency per trip is today's rule, and a form field would
  // be a second place for it to be wrong.
  const { data: trip } = await supabase
    .from("trips")
    .select("currency")
    .eq("id", parsed.data.tripId)
    .maybeSingle();

  const { error } = await supabase.from("settlements").insert({
    trip_id: parsed.data.tripId,
    from_party: from.party,
    from_user_id: from.userId,
    to_party: to.party,
    to_user_id: to.userId,
    amount_cents: amountCents,
    currency: trip?.currency ?? "USD",
    note: parsed.data.note || null,
    settled_on: parsed.data.settledOn || null,
    created_by: auth.userId,
  });

  if (error) return actionFailed("recordSettlement", error);

  revalidatePath(`/trips/${parsed.data.tripId}/budget`);
  return { ok: true, message: "Marked as paid." };
}

const deleteSettlementSchema = z.object({
  tripId: z.string().min(1),
  settlementId: z.string().min(1),
});

export async function deleteSettlement(
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  const parsed = parseForm(deleteSettlementSchema, formData);
  if (!parsed.success) return parsed.state;

  const auth = await requireTripRole(parsed.data.tripId, ["owner", "editor", "viewer"]);
  if (!auth.ok) return auth.state;

  const open = await requireOpenBudget(parsed.data.tripId);
  if (!open.ok) return open.state;

  const supabase = await createClient();
  const { data: existing } = await supabase
    .from("settlements")
    .select("id, created_by")
    .eq("id", parsed.data.settlementId)
    .eq("trip_id", parsed.data.tripId)
    .maybeSingle();

  if (!existing) return actionFailed("deleteSettlement/read", "transfer not found");
  if (auth.role !== "owner" && existing.created_by !== auth.userId) return NOT_YOURS;

  const { error } = await supabase
    .from("settlements")
    .delete()
    .eq("id", parsed.data.settlementId);

  if (error) return actionFailed("deleteSettlement", error);

  revalidatePath(`/trips/${parsed.data.tripId}/budget`);
  return { ok: true, message: "Transfer removed." };
}
