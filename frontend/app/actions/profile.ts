"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { requireSignedIn } from "@/lib/auth/guard";
import { createClient } from "@/lib/supabase/server";
import { actionFailed, parseForm, type FormState } from "@/lib/forms";

/**
 * Where somebody wants their money sent back to.
 *
 * This is the first genuinely sensitive thing a person types into the product,
 * so three decisions are worth stating rather than inferring from the code:
 *
 * - **It is opt-in by absence.** No row means no QR and no prompt. Nobody is
 *   asked for an account number to use the budget.
 * - **It is yours alone to write.** There is no organizer override, here or in
 *   the policy: nobody should be able to file an account number under somebody
 *   else's name. `requireSignedIn` rather than `requireTripRole`, because a
 *   profile is not scoped to a trip.
 * - **Clearing it is one gesture.** Submitting an empty account number deletes
 *   the row outright rather than blanking a column, so "I changed my mind" and
 *   "I never filled this in" end in the same state.
 *
 * Who may *read* it is the RLS policy on payment_details: you, and anyone you
 * share a trip with. See 20260806090000_phase2c_settling_up.sql for why that
 * is a table of its own instead of three columns on `users`, whose SELECT
 * policy is open to every authenticated account.
 */

const detailsSchema = z.object({
  /** The bank's 6-digit NAPAS BIN. Empty means "remove what I had". */
  bankCode: z.string().trim().max(12).optional(),
  accountNumber: z.string().trim().max(24).optional(),
  accountHolder: z.string().trim().max(80).optional(),
  /** Where to send the reader back to, so the rail can repaint. */
  tripId: z.string().min(1),
});

export async function savePaymentDetails(
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  const parsed = parseForm(detailsSchema, formData);
  if (!parsed.success) return parsed.state;

  const auth = await requireSignedIn();
  if (!auth.ok) return auth.state;

  const supabase = await createClient();
  const bankCode = (parsed.data.bankCode ?? "").trim();
  const account = (parsed.data.accountNumber ?? "").replace(/\s+/g, "");

  if (account === "" && bankCode === "") {
    const { error } = await supabase
      .from("payment_details")
      .delete()
      .eq("user_id", auth.userId);

    if (error) return actionFailed("savePaymentDetails/clear", error);

    revalidatePath(`/trips/${parsed.data.tripId}/budget`);
    return { ok: true, message: "Payment details removed." };
  }

  // Both halves or neither. A bank with no account, or an account with no bank,
  // builds no QR — and storing it would look like the feature was on when it
  // could never draw anything.
  if (!/^\d{6}$/.test(bankCode)) {
    return {
      ok: false,
      error: "Check the highlighted fields.",
      fieldErrors: { bankCode: "Pick a bank, or clear both fields." },
    };
  }
  if (!/^[A-Za-z0-9]{4,19}$/.test(account)) {
    return {
      ok: false,
      error: "Check the highlighted fields.",
      fieldErrors: { accountNumber: "An account number is 4 to 19 characters." },
    };
  }

  const { error } = await supabase.from("payment_details").upsert(
    {
      user_id: auth.userId,
      bank_code: bankCode,
      account_number: account,
      account_holder: parsed.data.accountHolder || null,
    },
    { onConflict: "user_id" },
  );

  if (error) return actionFailed("savePaymentDetails", error);

  revalidatePath(`/trips/${parsed.data.tripId}/budget`);
  return { ok: true, message: "Saved." };
}
