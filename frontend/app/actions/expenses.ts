"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { requireTripRole } from "@/lib/auth/guard";
import { createClient } from "@/lib/supabase/server";
import { parseAmountToCents } from "@/lib/format";
import { normaliseCategory } from "@/lib/budget/categories";
import { parseExpenseLine } from "@/lib/budget/quick-add";
import { FUND_ID, splitEqual, sharesAddUp, type Share } from "@/lib/settlement";
import { actionFailed, parseForm, type FormState } from "@/lib/forms";

/**
 * Expense mutations (F6 / UC-22 – UC-24).
 *
 * Three things are decided here rather than in Postgres, per §5.0:
 *
 * - **Who may log one.** Everybody, viewers included. A viewer who paid for
 *   lunch is still owed for it, so this is the one write in the product that is
 *   not gated on `canEdit`.
 * - **Who may change one.** See `mayChange` — it depends on whether anyone has
 *   been put on the paying side yet, which is the whole point of drafts.
 * - **What the shares are.** Computed here, never posted by the client: a
 *   browser that could name its own share amounts could put the whole bill on
 *   one person. The constraint trigger re-checks that they add up, because a
 *   member can reach PostgREST directly (TC-E17) and that has to hold there too.
 *
 * A draft — no amount yet, or nobody on the paying side yet — carries no shares
 * at all. `inLedger` in lib/data/expenses.ts is the read-side twin of that rule
 * and `expense_shares_add_up` is the enforcement; all three have to agree.
 */

const SPLIT_TYPES = ["equal", "subset", "custom"] as const;

/**
 * The paying side, as one form value.
 *
 * A single dropdown posts either a user id, the literal "fund", or "" for
 * nobody-yet, and this is the only place that fans it back out into the two
 * columns. Two separate fields would let a form post "fund" *and* a payer, and
 * the CHECK constraint would be the thing that explained it — a 500 where a
 * sentence belongs.
 */
function payingSide(paidBy: string): {
  paidFrom: "member" | "fund";
  payerId: string | null;
} {
  if (paidBy === FUND_ID) return { paidFrom: "fund", payerId: null };
  return { paidFrom: "member", payerId: paidBy || null };
}

const expenseFields = {
  tripId: z.string().min(1),
  description: z.string().trim().min(1, "What was this for?"),
  /** Empty is legal: an expense nobody has priced yet is still worth noting. */
  amount: z.string().trim().optional(),
  /** A user id, "fund", or "" for not decided yet. */
  paidBy: z.string().optional(),
  category: z.string().trim().max(40, "Keep the category short.").optional(),
  splitType: z.enum(SPLIT_TYPES).default("equal"),
  /** Comma-separated user ids. Ignored when the split is custom. */
  participants: z.string().optional(),
  /** JSON object of user id → typed amount. Only read when custom. */
  customShares: z.string().optional(),
  activityId: z.string().optional(),
  spentOn: z.string().optional(),
};

const createExpenseSchema = z.object(expenseFields);
const updateExpenseSchema = z
  .object(expenseFields)
  .extend({ expenseId: z.string().min(1) });

const NOT_YOURS: FormState = {
  ok: false,
  error: "Only the person who paid, or the organizer, can change an expense.",
};

type Parsed = z.infer<typeof createExpenseSchema>;

/** The expense as stored, so nothing trusts the posted payer or amount. */
async function readExpense(tripId: string, expenseId: string) {
  const supabase = await createClient();
  const { data } = await supabase
    .from("expenses")
    // Everything update_expense overwrites, because it replaces the whole row
    // rather than patching it — a one-field action still has to hand back the
    // fields it is not changing, or they are set to NULL by omission.
    .select(
      "id, payer_id, paid_from, created_by, amount_cents, category, split_type, description, activity_id, spent_on, shares:expense_shares(user_id, amount_cents)",
    )
    .eq("id", expenseId)
    .eq("trip_id", tripId)
    .maybeSingle();
  return data;
}

type Stored = NonNullable<Awaited<ReturnType<typeof readExpense>>>;

/**
 * The split to write when a one-gesture edit does not mean to change it.
 *
 * Keeps whatever is already there as long as it is still a legal split of the
 * amount. Without this, changing who paid through the dropdown would silently
 * flatten a custom split back to equal — the row would still add up, so nothing
 * would complain, and the person who carefully typed uneven shares would find
 * them gone.
 *
 * When the shares no longer fit — the amount changed, or the expense is
 * entering the ledger for the first time and has none — equal across the whole
 * roster. That is what the quick path means by "we paid for this"; anything
 * more specific is the dialog.
 */
async function keepOrResplit(
  tripId: string,
  existing: Stored,
  amountCents: number | null,
  inLedger: boolean,
): Promise<Share[]> {
  if (amountCents === null || !inLedger) return [];

  const current: Share[] = existing.shares.map((s) => ({
    userId: s.user_id,
    amountCents: s.amount_cents,
  }));
  if (current.length > 0 && sharesAddUp(amountCents, current)) return current;

  return splitEqual(amountCents, (await rosterOf(tripId)).sharing);
}

/**
 * Whether this member may change this expense (UC-24, extended for the fund).
 *
 * Three cases, and the difference between them is who the row belongs to:
 *
 * - **Nobody on the paying side yet.** It belongs to the group — leaving it
 *   unassigned is exactly the invitation for whoever is holding the money to
 *   come and finish it. Any member may.
 * - **The fund paid.** Nobody fronted anything personally, so there is no payer
 *   to defer to. The organizer, or whoever logged it.
 * - **A person paid.** That person, or the organizer. Without this an editor
 *   could rewrite what somebody else says they paid.
 */
function mayChange(existing: Stored, auth: { userId: string; role: string }): boolean {
  if (auth.role === "owner") return true;
  if (existing.paid_from === "member" && existing.payer_id === null) return true;
  if (existing.paid_from === "fund") return existing.created_by === auth.userId;
  return existing.payer_id === auth.userId;
}

/**
 * Turn the posted form into shares, or into the sentence explaining why not.
 *
 * Returns no shares at all when the expense is not yet in the ledger, which is
 * the draft case: a share says who owed, and with nobody on the paying side
 * there is no other half to it.
 *
 * `equal` and `subset` differ only in who is on the list, so they share the
 * arithmetic: floor the amount, hand the leftover hundredths to the earliest
 * joiners. `custom` is the one that can fail, and when it does the message
 * names the difference rather than saying "invalid" — a person who is 30 cents
 * out wants to know that, not that they were wrong.
 */
function sharesFor(
  data: Parsed,
  amountCents: number | null,
  paidFrom: "member" | "fund",
  payerId: string | null,
  roster: Roster,
): { ok: true; shares: Share[] } | { ok: false; state: FormState } {
  if (amountCents === null || (paidFrom === "member" && payerId === null)) {
    return { ok: true, shares: [] };
  }

  if (data.splitType === "custom") {
    let typed: Record<string, string>;
    try {
      typed = JSON.parse(data.customShares || "{}");
    } catch {
      return { ok: false, state: fieldError("customShares", "Check the amounts.") };
    }

    const shares: Share[] = [];
    for (const [userId, raw] of Object.entries(typed)) {
      const cents = parseAmountToCents(raw);
      if (cents === null || cents < 0) {
        return {
          ok: false,
          state: fieldError("customShares", "Every amount has to be a number."),
        };
      }
      if (cents > 0) shares.push({ userId, amountCents: cents });
    }

    if (!sharesAddUp(amountCents, shares)) {
      const difference = amountCents - shares.reduce((t, s) => t + s.amountCents, 0);
      const off = Math.abs(difference) / 100;
      return {
        ok: false,
        state: fieldError(
          "customShares",
          difference > 0
            ? `That leaves ${off} unaccounted for.`
            : `That is ${off} more than the total.`,
        ),
      };
    }

    return { ok: true, shares };
  }

  const chosen = (data.participants ?? "")
    .split(",")
    .map((id) => id.trim())
    .filter(Boolean);

  // Roster order, not the order the checkboxes were posted in: splitEqual hands
  // the leftover hundredths to whoever comes first, and that has to be stable so
  // re-saving an expense does not move the odd cent around.
  //
  // An empty selection means "everyone who is on this trip", which is what the
  // quick-add path wants and what "split equally" says on the tin — so it reads
  // `sharing`, which leaves out anyone who has said they are not coming. A
  // selection made by hand reads `all`, because picking somebody explicitly is
  // an answer that outranks their attendance: they may well owe for the deposit
  // even though they later dropped out.
  const participants =
    chosen.length === 0 ? roster.sharing : roster.all.filter((id) => chosen.includes(id));

  if (participants.length === 0) {
    return {
      ok: false,
      state: fieldError("participants", "Pick at least one person to split this between."),
    };
  }

  return { ok: true, shares: splitEqual(amountCents, participants) };
}

/**
 * A problem with one input, reported the way parseForm does it: the banner
 * points, the field explains. Putting the same sentence in both prints it twice
 * on screen.
 */
function fieldError(field: string, message: string): FormState {
  return {
    ok: false,
    error: "Check the highlighted fields.",
    fieldErrors: { [field]: message },
  };
}

/** Who may be in a share, and who an unqualified "split it equally" means. */
type Roster = { all: string[]; sharing: string[] };

/**
 * The roster in join order, split into everyone and everyone who is sharing.
 *
 * Two lists, because they answer different questions. `all` is who may legally
 * appear in a share: the dialog offers the whole roster, and somebody who has
 * said they are not coming can still be owed for the deposit they already paid.
 * `sharing` is who an *unqualified* "split it equally" means, and that has to
 * leave out anyone who answered "not coming" — charging them a share of every
 * meal on a trip they are not on is not what the group meant.
 *
 * It also contradicted `headcount` in lib/data/expenses.ts, which has always
 * excluded them from the per-head figure. Two numbers on the same screen
 * disagreed about the same person; this is which one was wrong.
 *
 * **NULL attendance still shares.** Not having answered is not the same as
 * being out — the same rule headcount uses, and it has to stay the same rule or
 * the two drift again.
 *
 * Join order, oldest first, because splitEqual hands the leftover hundredths to
 * whoever comes first and that has to be stable across a re-save.
 */
async function rosterOf(tripId: string): Promise<Roster> {
  const supabase = await createClient();
  const { data } = await supabase
    .from("trip_members")
    .select("user_id, attendance")
    .eq("trip_id", tripId)
    .order("created_at", { ascending: true });

  const rows = data ?? [];
  const all = rows.map((m) => m.user_id);
  const sharing = rows.filter((m) => m.attendance !== "no").map((m) => m.user_id);

  // Everybody answering "no" is not a real trip, but it is a reachable state,
  // and an equal split across nobody would write an expense with no shares —
  // which pushes the trip off zero and makes calculateSettlements refuse the
  // whole list. Falling back to the full roster keeps the ledger consistent and
  // leaves the group something to correct.
  return { all, sharing: sharing.length > 0 ? sharing : all };
}

/** One currency per trip, copied at write time rather than posted. */
async function currencyOf(tripId: string): Promise<string> {
  const supabase = await createClient();
  const { data } = await supabase
    .from("trips")
    .select("currency")
    .eq("id", tripId)
    .maybeSingle();
  return data?.currency ?? "USD";
}

/** The shares in the shape the RPC takes them. */
function asJson(shares: Share[]) {
  return shares.map((s) => ({ user_id: s.userId, amount_cents: s.amountCents }));
}

export async function createExpense(
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  const parsed = parseForm(createExpenseSchema, formData);
  if (!parsed.success) return parsed.state;

  // Viewers included, deliberately — see the note at the top of this file.
  const auth = await requireTripRole(parsed.data.tripId, ["owner", "editor", "viewer"]);
  if (!auth.ok) return auth.state;

  const amount = parsed.data.amount?.trim() ?? "";
  let amountCents: number | null = null;
  if (amount !== "") {
    amountCents = parseAmountToCents(amount);
    if (amountCents === null || amountCents <= 0) {
      return fieldError("amount", "Give an amount greater than zero.");
    }
  }

  const { paidFrom, payerId } = payingSide(parsed.data.paidBy ?? "");
  const roster = await rosterOf(parsed.data.tripId);
  const shares = sharesFor(parsed.data, amountCents, paidFrom, payerId, roster);
  if (!shares.ok) return shares.state;

  const supabase = await createClient();
  const { error } = await supabase.rpc("create_expense", {
    p_trip_id: parsed.data.tripId,
    p_description: parsed.data.description,
    p_currency: await currencyOf(parsed.data.tripId),
    p_split_type: parsed.data.splitType,
    p_paid_from: paidFrom,
    p_shares: asJson(shares.shares),
    p_amount_cents: amountCents ?? undefined,
    p_payer_id: payerId ?? undefined,
    p_category: normaliseCategory(parsed.data.category) ?? undefined,
    p_activity_id: parsed.data.activityId || undefined,
    p_spent_on: parsed.data.spentOn || undefined,
  });

  if (error) return actionFailed("createExpense", error);

  revalidatePath(`/trips/${parsed.data.tripId}/budget`);
  return {
    ok: true,
    message: amountCents === null ? "Noted — add the amount when you know it." : "Expense logged.",
  };
}

export async function updateExpense(
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  const parsed = parseForm(updateExpenseSchema, formData);
  if (!parsed.success) return parsed.state;

  const auth = await requireTripRole(parsed.data.tripId, ["owner", "editor", "viewer"]);
  if (!auth.ok) return auth.state;

  // Read the stored row rather than believing the form, the same way deleteTrip
  // checks the typed name against the stored one.
  const existing = await readExpense(parsed.data.tripId, parsed.data.expenseId);
  if (!existing) return actionFailed("updateExpense/read", "expense not found");
  if (!mayChange(existing, auth)) return NOT_YOURS;

  const amount = parsed.data.amount?.trim() ?? "";
  let amountCents: number | null = null;
  if (amount !== "") {
    amountCents = parseAmountToCents(amount);
    if (amountCents === null || amountCents <= 0) {
      return fieldError("amount", "Give an amount greater than zero.");
    }
  }

  const { paidFrom, payerId } = payingSide(parsed.data.paidBy ?? "");
  const roster = await rosterOf(parsed.data.tripId);
  const shares = sharesFor(parsed.data, amountCents, paidFrom, payerId, roster);
  if (!shares.ok) return shares.state;

  const supabase = await createClient();
  const { error } = await supabase.rpc("update_expense", {
    p_expense_id: parsed.data.expenseId,
    p_description: parsed.data.description,
    p_split_type: parsed.data.splitType,
    p_paid_from: paidFrom,
    p_shares: asJson(shares.shares),
    p_amount_cents: amountCents ?? undefined,
    p_payer_id: payerId ?? undefined,
    p_category: normaliseCategory(parsed.data.category) ?? undefined,
    p_activity_id: parsed.data.activityId || undefined,
    p_spent_on: parsed.data.spentOn || undefined,
  });

  if (error) return actionFailed("updateExpense", error);

  revalidatePath(`/trips/${parsed.data.tripId}/budget`);
  return { ok: true, message: "Expense updated." };
}

// ============================================================================
// The two one-gesture edits
//
// Both exist because the point of this screen is that nothing needs a dialog.
// They read the stored row, change exactly one thing, and recompute the shares
// through the same RPC — so an expense that crosses into the ledger by having a
// payer assigned gets split in the same breath, and the constraint never sees a
// half-finished row.
// ============================================================================

const quickAddSchema = z.object({
  tripId: z.string().min(1),
  /** One typed line: "Dinner 450k", or just "Dinner". */
  line: z.string().trim().min(1, "Type what the money went on."),
  category: z.string().trim().max(40).optional(),
});

/**
 * The whole create path for the common case: a sentence and Enter (UC-22).
 *
 * Everything is defaulted and everything is editable afterwards on the row.
 * The paying side is deliberately left *unassigned* rather than guessed at:
 * most of the time the answer is "the fund, probably" and quietly writing that
 * down would put a number into the balances that nobody agreed to.
 */
export async function quickAddExpense(
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  const parsed = parseForm(quickAddSchema, formData);
  if (!parsed.success) return parsed.state;

  const auth = await requireTripRole(parsed.data.tripId, ["owner", "editor", "viewer"]);
  if (!auth.ok) return auth.state;

  const { description, amountCents } = parseExpenseLine(parsed.data.line);
  if (description === "") {
    return fieldError("line", "Give it a name as well as a number.");
  }

  const supabase = await createClient();
  const { error } = await supabase.rpc("create_expense", {
    p_trip_id: parsed.data.tripId,
    p_description: description,
    p_currency: await currencyOf(parsed.data.tripId),
    p_split_type: "equal",
    p_paid_from: "member",
    p_shares: [],
    p_amount_cents: amountCents ?? undefined,
    p_category: normaliseCategory(parsed.data.category) ?? undefined,
  });

  if (error) return actionFailed("quickAddExpense", error);

  revalidatePath(`/trips/${parsed.data.tripId}/budget`);
  return {
    ok: true,
    message:
      amountCents === null
        ? `Added "${description}" — add the amount when you know it.`
        : `Added "${description}".`,
  };
}

const assignSchema = z.object({
  tripId: z.string().min(1),
  expenseId: z.string().min(1),
  /** A user id, "fund", or "" to put it back to nobody. */
  paidBy: z.string(),
});

/**
 * Say who covered this, and split it in the same move (UC-24).
 *
 * This is the dropdown on the row, and it is the moment an expense joins the
 * ledger. The split is equal across the whole roster, because that is what the
 * quick path means by "we paid for this" — anything more specific is the dialog.
 */
export async function assignPayer(
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  const parsed = parseForm(assignSchema, formData);
  if (!parsed.success) return parsed.state;

  const auth = await requireTripRole(parsed.data.tripId, ["owner", "editor", "viewer"]);
  if (!auth.ok) return auth.state;

  const existing = await readExpense(parsed.data.tripId, parsed.data.expenseId);
  if (!existing) return actionFailed("assignPayer/read", "expense not found");
  if (!mayChange(existing, auth)) return NOT_YOURS;

  const { paidFrom, payerId } = payingSide(parsed.data.paidBy);
  const amountCents = existing.amount_cents;

  // Splitting needs an amount. Assigning a payer to a costed draft is the
  // normal case; doing it to one that still has no number is allowed and just
  // leaves it a draft, so the dropdown never refuses a choice.
  const shares = await keepOrResplit(
    parsed.data.tripId,
    existing,
    amountCents,
    paidFrom === "fund" || payerId !== null,
  );

  const supabase = await createClient();
  const { error } = await supabase.rpc("update_expense", {
    p_expense_id: parsed.data.expenseId,
    p_description: existing.description,
    p_split_type: existing.split_type,
    p_paid_from: paidFrom,
    p_shares: asJson(shares),
    p_amount_cents: amountCents ?? undefined,
    p_payer_id: payerId ?? undefined,
    p_category: existing.category ?? undefined,
    p_activity_id: existing.activity_id ?? undefined,
    p_spent_on: existing.spent_on ?? undefined,
  });

  if (error) return actionFailed("assignPayer", error);

  revalidatePath(`/trips/${parsed.data.tripId}/budget`);
  return { ok: true, message: "Updated." };
}

const amountSchema = z.object({
  tripId: z.string().min(1),
  expenseId: z.string().min(1),
  amount: z.string().trim().min(1, "How much was it?"),
});

/**
 * Put a number on a draft, and split it in the same move.
 *
 * The other half of `assignPayer`: between them the two blanks on a draft row
 * can each be filled without opening anything. Same rule about the split — an
 * expense that only reaches the ledger once both are answered gets divided
 * equally across the roster at that moment, and anything more specific is what
 * the dialog is for.
 */
export async function setExpenseAmount(
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  const parsed = parseForm(amountSchema, formData);
  if (!parsed.success) return parsed.state;

  const auth = await requireTripRole(parsed.data.tripId, ["owner", "editor", "viewer"]);
  if (!auth.ok) return auth.state;

  const existing = await readExpense(parsed.data.tripId, parsed.data.expenseId);
  if (!existing) return actionFailed("setExpenseAmount/read", "expense not found");
  if (!mayChange(existing, auth)) return NOT_YOURS;

  const amountCents = parseAmountToCents(parsed.data.amount);
  if (amountCents === null || amountCents <= 0) {
    return fieldError("amount", "Give an amount greater than zero.");
  }

  const shares = await keepOrResplit(
    parsed.data.tripId,
    existing,
    amountCents,
    existing.paid_from === "fund" || existing.payer_id !== null,
  );

  const supabase = await createClient();
  const { error } = await supabase.rpc("update_expense", {
    p_expense_id: parsed.data.expenseId,
    p_description: existing.description,
    p_split_type: existing.split_type,
    p_paid_from: existing.paid_from,
    p_shares: asJson(shares),
    p_amount_cents: amountCents,
    p_payer_id: existing.payer_id ?? undefined,
    p_category: existing.category ?? undefined,
    p_activity_id: existing.activity_id ?? undefined,
    p_spent_on: existing.spent_on ?? undefined,
  });

  if (error) return actionFailed("setExpenseAmount", error);

  revalidatePath(`/trips/${parsed.data.tripId}/budget`);
  return { ok: true, message: "Amount saved." };
}

const estimateSchema = z.object({
  tripId: z.string().min(1),
  expenseId: z.string().min(1),
  /** "" removes the estimate. */
  estimate: z.string().trim(),
});

/**
 * What a draft is expected to cost.
 *
 * A plain UPDATE rather than a parameter on the RPC, the same shape as
 * setExpenseCategory below and for the same reason: an estimate changes no
 * money, produces no shares and has nothing for a transaction to hold together.
 * Widening `create_expense` and `update_expense` to carry it would cost a
 * REVOKE/GRANT pair, a docs §9 row and an RPC_ARGS entry in the permission
 * specs, for a column nothing else reads.
 *
 * **An estimate is never money.** It has no bearing on `inLedger`, on
 * `sharesFor`, or on the expense_shares_add_up trigger — the three places that
 * decide whether an expense carries shares. Once a real amount is known it goes
 * in `amount_cents` and the estimate stays as the record of what was guessed.
 */
export async function setExpenseEstimate(
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  const parsed = parseForm(estimateSchema, formData);
  if (!parsed.success) return parsed.state;

  const auth = await requireTripRole(parsed.data.tripId, ["owner", "editor", "viewer"]);
  if (!auth.ok) return auth.state;

  const existing = await readExpense(parsed.data.tripId, parsed.data.expenseId);
  if (!existing) return actionFailed("setExpenseEstimate/read", "expense not found");
  if (!mayChange(existing, auth)) return NOT_YOURS;

  let estimatedCents: number | null = null;
  if (parsed.data.estimate !== "") {
    estimatedCents = parseAmountToCents(parsed.data.estimate);
    if (estimatedCents === null || estimatedCents <= 0) {
      return fieldError("estimate", "Give an amount greater than zero, or clear it.");
    }
  }

  const supabase = await createClient();
  const { error } = await supabase
    .from("expenses")
    .update({ estimated_cents: estimatedCents })
    .eq("id", parsed.data.expenseId);

  if (error) return actionFailed("setExpenseEstimate", error);

  revalidatePath(`/trips/${parsed.data.tripId}/budget`);
  return {
    ok: true,
    message: estimatedCents === null ? "Estimate cleared." : "Estimate saved.",
  };
}

const categorySchema = z.object({
  tripId: z.string().min(1),
  expenseId: z.string().min(1),
  /** "" files it back under uncategorised. */
  category: z.string().trim().max(40, "Keep the category short."),
});

/** Where a dropped card lands. One column, nothing else touched. */
export async function setExpenseCategory(
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  const parsed = parseForm(categorySchema, formData);
  if (!parsed.success) return parsed.state;

  const auth = await requireTripRole(parsed.data.tripId, ["owner", "editor", "viewer"]);
  if (!auth.ok) return auth.state;

  const existing = await readExpense(parsed.data.tripId, parsed.data.expenseId);
  if (!existing) return actionFailed("setExpenseCategory/read", "expense not found");
  if (!mayChange(existing, auth)) return NOT_YOURS;

  // A plain UPDATE rather than the RPC: filing something under "Food" cannot
  // change what it cost or who owes it, so there is no split to recompute and
  // nothing for a transaction to hold together.
  const supabase = await createClient();
  const { error } = await supabase
    .from("expenses")
    .update({ category: normaliseCategory(parsed.data.category) })
    .eq("id", parsed.data.expenseId);

  if (error) return actionFailed("setExpenseCategory", error);

  revalidatePath(`/trips/${parsed.data.tripId}/budget`);
  return { ok: true, message: "Moved." };
}

const deleteExpenseSchema = z.object({
  tripId: z.string().min(1),
  expenseId: z.string().min(1),
});

export async function deleteExpense(
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  const parsed = parseForm(deleteExpenseSchema, formData);
  if (!parsed.success) return parsed.state;

  const auth = await requireTripRole(parsed.data.tripId, ["owner", "editor", "viewer"]);
  if (!auth.ok) return auth.state;

  const existing = await readExpense(parsed.data.tripId, parsed.data.expenseId);
  if (!existing) return actionFailed("deleteExpense/read", "expense not found");
  if (!mayChange(existing, auth)) return NOT_YOURS;

  // The shares go with it through ON DELETE CASCADE, which is what keeps the
  // balances summing to zero afterwards.
  const supabase = await createClient();
  const { error } = await supabase
    .from("expenses")
    .delete()
    .eq("id", parsed.data.expenseId);

  if (error) return actionFailed("deleteExpense", error);

  revalidatePath(`/trips/${parsed.data.tripId}/budget`);
  return { ok: true, message: "Expense deleted." };
}
