"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { requireOpenBudget, requireTripRole } from "@/lib/auth/guard";
import { createClient } from "@/lib/supabase/server";
import { formatCents, parseAmountToCents } from "@/lib/format";
import { normaliseCategory } from "@/lib/budget/categories";
import { MAX_QUANTITY, lineTotal, parseQuantity } from "@/lib/budget/plan";
import { parseExpenseLine } from "@/lib/budget/quick-add";
import { FUND_ID, splitEqual, sharesAddUp, type Share } from "@/lib/settlement";
import { todayISO } from "@/lib/trips/schedule";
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
    // Everything update_expense overwrites, plus the three line-item columns
    // it does not touch — `setExpenseLine` and `setExpenseAmount` both have to
    // know what rate is currently on the row before deciding whether it still
    // multiplies out.
    .select(
      "id, payer_id, paid_from, created_by, amount_cents, estimated_cents, unit_cents, quantity, category, split_type, description, activity_id, spent_on, shares:expense_shares(user_id, amount_cents)",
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
function keepOrResplit(
  roster: Roster,
  existing: Stored,
  amountCents: number | null,
  inLedger: boolean,
): Share[] {
  if (amountCents === null || !inLedger) return [];

  const current: Share[] = existing.shares.map((s) => ({
    userId: s.user_id,
    amountCents: s.amount_cents,
  }));
  if (current.length > 0 && sharesAddUp(amountCents, current)) return current;

  return splitEqual(amountCents, roster.sharing);
}

/**
 * What just happened to the split, in a sentence.
 *
 * The two one-gesture edits below both compute a split as a side effect of
 * answering a different question — "who paid", "how much was it" — and until
 * now they said "Updated." and left the reader to find out afterwards, in the
 * row's fine print, who had been put on the hook and for how much. That silence
 * is the whole reason splitting reads as hard to understand: the calculation is
 * correct, invisible, and triggered by a control that does not look like it
 * splits anything.
 *
 * "3 of 5" rather than "3 ways", for the reason recorded on ExpenseRow: a count
 * on its own does not say whether it was everybody, which is the one thing the
 * person reading it wants to know.
 */
function splitMessage(shares: Share[], roster: Roster, currency: string): string {
  if (shares.length === 0) {
    return "Saved — still a draft, so it is nobody's share yet.";
  }

  const first = shares[0].amountCents;
  // splitEqual hands the leftover hundredths to the earliest joiners, so an
  // even split can still differ by a cent. A custom one differs by more.
  const even = shares.every((share) => Math.abs(share.amountCents - first) <= 1);
  const who = `${shares.length} of ${roster.all.length}`;

  return even
    ? `Split between ${who} — ${formatCents(first, currency)} each.`
    : `Split between ${who}, unevenly.`;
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

  const open = await requireOpenBudget(parsed.data.tripId);
  if (!open.ok) return open.state;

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

  const open = await requireOpenBudget(parsed.data.tripId);
  if (!open.ok) return open.state;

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
// The one-gesture edits
//
// All of these exist because the point of this screen is that nothing needs a
// dialog. They read the stored row, change exactly one thing, and recompute the
// shares through the same RPC — so an expense that crosses into the ledger by
// having a payer assigned gets split in the same breath, and the constraint
// never sees a half-finished row.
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
 *
 * **The paying side defaults to the pot (2026-08-12), and this reverses a rule
 * that had been held on purpose.** It used to be left unassigned, on the
 * argument that the answer is usually "the fund, probably" and that quietly
 * writing down a *probably* puts a number nobody agreed to into everyone's
 * balance. What that argument missed is the cost of the alternative: an amber
 * "Who paid?" pill on every row means the state of a trip where nothing has
 * gone wrong is a screen full of warnings, and a warning that fires on every
 * row is one nobody reads. This product already assumes a pot — the whole
 * settling-up panel settles each person against it — so the pot is not a guess,
 * it is the default the group set up. Somebody who fronted a cost personally
 * changes one dropdown, which is the same one gesture the old design demanded
 * of *every* row.
 *
 * The trade is real and worth naming: a mistyped line now moves balances
 * immediately rather than sitting inert until somebody finishes it, and the row
 * belongs to whoever logged it (`mayChange`'s fund branch) rather than to the
 * group. Both are recoverable in one edit; twelve amber pills were not.
 *
 * **A composer with a unit price, a quantity, a total, a payer and a note
 * briefly replaced this, and it was cut back the same day (2026-08-10).** The
 * arithmetic genuinely needed somewhere better than a hover-revealed pair of
 * 28px boxes — but a create form is the wrong somewhere. Six fields is six
 * decisions taken at the till, and the reason this box is one box is that only
 * one of the six is knowable then. The numbers moved onto the row instead,
 * where `LineCells` keeps them as a spreadsheet's three columns.
 */
export async function quickAddExpense(
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  const parsed = parseForm(quickAddSchema, formData);
  if (!parsed.success) return parsed.state;

  const auth = await requireTripRole(parsed.data.tripId, ["owner", "editor", "viewer"]);
  if (!auth.ok) return auth.state;

  const open = await requireOpenBudget(parsed.data.tripId);
  if (!open.ok) return open.state;

  const { description, amountCents } = parseExpenseLine(parsed.data.line);
  if (description === "") {
    return fieldError("line", "Give it a name as well as a number.");
  }

  // The pot pays, so the row is in the ledger the moment it has a number — and
  // an expense in the ledger must carry shares that add up (the constraint
  // trigger holds this even for a member writing straight to PostgREST). Equal
  // across whoever is coming, the same split `assignPayer` computes when the
  // dropdown is answered by hand.
  const roster = await rosterOf(parsed.data.tripId);
  const shares = amountCents === null ? [] : splitEqual(amountCents, roster.sharing);
  const currency = await currencyOf(parsed.data.tripId);

  const supabase = await createClient();
  const { error } = await supabase.rpc("create_expense", {
    p_trip_id: parsed.data.tripId,
    p_description: description,
    p_currency: currency,
    p_split_type: "equal",
    p_paid_from: "fund",
    p_shares: asJson(shares),
    p_amount_cents: amountCents ?? undefined,
    p_category: normaliseCategory(parsed.data.category) ?? undefined,
    // Stamped with the server's date. The board no longer shows a date at all,
    // but the export prints it and it is the only thing that can ever put a
    // trip's costs in the order they happened.
    p_spent_on: todayISO(),
  });

  if (error) return actionFailed("quickAddExpense", error);

  revalidatePath(`/trips/${parsed.data.tripId}/budget`);
  return {
    ok: true,
    message:
      amountCents === null
        ? `Added "${description}" — add the amount when you know it.`
        : // The split happened as a side effect of a gesture that never
          // mentioned it, which is exactly the case `splitMessage` exists for.
          `Added "${description}" — the pot paid. ${splitMessage(shares, roster, currency)}`,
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

  const open = await requireOpenBudget(parsed.data.tripId);
  if (!open.ok) return open.state;

  const existing = await readExpense(parsed.data.tripId, parsed.data.expenseId);
  if (!existing) return actionFailed("assignPayer/read", "expense not found");
  if (!mayChange(existing, auth)) return NOT_YOURS;

  const { paidFrom, payerId } = payingSide(parsed.data.paidBy);
  const amountCents = existing.amount_cents;

  // Splitting needs an amount. Assigning a payer to a costed draft is the
  // normal case; doing it to one that still has no number is allowed and just
  // leaves it a draft, so the dropdown never refuses a choice.
  const roster = await rosterOf(parsed.data.tripId);
  const shares = keepOrResplit(
    roster,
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
  return {
    ok: true,
    message: splitMessage(shares, roster, await currencyOf(parsed.data.tripId)),
  };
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

  const open = await requireOpenBudget(parsed.data.tripId);
  if (!open.ok) return open.state;

  const existing = await readExpense(parsed.data.tripId, parsed.data.expenseId);
  if (!existing) return actionFailed("setExpenseAmount/read", "expense not found");
  if (!mayChange(existing, auth)) return NOT_YOURS;

  const amountCents = parseAmountToCents(parsed.data.amount);
  if (amountCents === null || amountCents <= 0) {
    return fieldError("amount", "Give an amount greater than zero.");
  }

  const roster = await rosterOf(parsed.data.tripId);
  const shares = keepOrResplit(
    roster,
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

  // A total typed by hand outranks the rate that used to explain it — but only
  // when the two have actually parted company. Clearing it unconditionally
  // would throw away a true "216,000 × 10" the moment somebody confirmed the
  // 2,160,000 it predicted, which is the normal way a planned row becomes a
  // real one. Best-effort: the total is already correct and committed, and a
  // stale unit price is a caption, not money.
  if (
    existing.unit_cents !== null &&
    lineTotal(existing.unit_cents, existing.quantity) !== amountCents
  ) {
    await supabase
      .from("expenses")
      .update({ unit_cents: null })
      .eq("id", parsed.data.expenseId);
  }

  revalidatePath(`/trips/${parsed.data.tripId}/budget`);
  return {
    ok: true,
    message: splitMessage(shares, roster, await currencyOf(parsed.data.tripId)),
  };
}

const lineSchema = z.object({
  tripId: z.string().min(1),
  expenseId: z.string().min(1),
  /** "" clears the rate and leaves whatever total is already there. */
  unit: z.string().trim(),
  quantity: z.string().trim(),
});

/**
 * What one of these costs, and how many of them — the two columns every trip
 * spreadsheet has before the total.
 *
 * **The product is money, always** — and that is a reversal, made on 2026-08-10
 * when the row's three numbers became always-visible cells rather than a
 * hover-revealed caption.
 *
 * It used to branch: a row with no amount yet was a plan, so the rate fed
 * `estimated_cents`; a row that already had an amount was money, so the rate fed
 * `amount_cents` and re-split. The rule was defensible on paper and unreadable
 * in the hand — **the same two boxes did two different things depending on a
 * state the person could not see**, and the state they were usually in was
 * "no amount yet", which is exactly when they were typing a real price off a
 * real receipt. Typing a number into a cell writes that number down. An
 * estimate is still available, still separate, and still says "≈".
 *
 * So: a product always goes to `amount_cents` through `update_expense`, and
 * re-splits in the same breath. Multiplying a cost by three has to move the
 * balances, or the ledger says one thing and the settlement list another. A row
 * with nobody on the paying side stays a draft with no shares — an amount alone
 * has never been enough to owe anybody anything.
 *
 * The rate itself lands in a second, plain UPDATE. That is deliberately not
 * inside the RPC: `unit_cents` and `quantity` produce no shares and carry no
 * money, so widening `update_expense` for them would cost a REVOKE/GRANT pair,
 * a docs §9 row and an `RPC_ARGS` entry in tests/api/permissions.spec.ts for
 * two columns nothing derives from. If the second write fails, the total is
 * still right and the caption is missing — the survivable half of the pair.
 *
 * **Quantity is never read as a headcount.** It is how many units were bought;
 * who shares them is `sharesFor`, and the two are allowed to be five and ten.
 */
export async function setExpenseLine(
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  const parsed = parseForm(lineSchema, formData);
  if (!parsed.success) return parsed.state;

  const auth = await requireTripRole(parsed.data.tripId, ["owner", "editor", "viewer"]);
  if (!auth.ok) return auth.state;

  const open = await requireOpenBudget(parsed.data.tripId);
  if (!open.ok) return open.state;

  const existing = await readExpense(parsed.data.tripId, parsed.data.expenseId);
  if (!existing) return actionFailed("setExpenseLine/read", "expense not found");
  if (!mayChange(existing, auth)) return NOT_YOURS;

  // An empty quantity means "leave it as it is" rather than "one": the field is
  // edited beside the unit price and blanking it while retyping a price should
  // not quietly reset a count somebody entered earlier.
  let quantity = existing.quantity;
  if (parsed.data.quantity !== "") {
    const typed = parseQuantity(parsed.data.quantity);
    if (typed === null) {
      return fieldError(
        "quantity",
        `Give a whole number of units, 1 to ${MAX_QUANTITY}.`,
      );
    }
    quantity = typed;
  }

  let unitCents: number | null = null;
  if (parsed.data.unit !== "") {
    unitCents = parseAmountToCents(parsed.data.unit);
    if (unitCents === null || unitCents <= 0) {
      return fieldError("unit", "Give a unit price greater than zero, or clear it.");
    }
  }

  const supabase = await createClient();
  const total = unitCents === null ? null : lineTotal(unitCents, quantity);

  // Clearing the rate drops the caption and leaves the total alone: deleting a
  // unit price is not a claim that the money was never spent. It cannot go
  // further than that either — there is no "un-price this row" gesture, and
  // inventing one here would make an empty box destructive.
  if (total === null) {
    const { error } = await supabase
      .from("expenses")
      .update({ unit_cents: null, quantity })
      .eq("id", parsed.data.expenseId);

    if (error) return actionFailed("setExpenseLine/clear", error);

    revalidatePath(`/trips/${parsed.data.tripId}/budget`);
    return { ok: true, message: "Rate cleared." };
  }

  const roster = await rosterOf(parsed.data.tripId);
  const shares = keepOrResplit(
    roster,
    existing,
    total,
    existing.paid_from === "fund" || existing.payer_id !== null,
  );

  const { error } = await supabase.rpc("update_expense", {
    p_expense_id: parsed.data.expenseId,
    p_description: existing.description,
    p_split_type: existing.split_type,
    p_paid_from: existing.paid_from,
    p_shares: asJson(shares),
    p_amount_cents: total,
    p_payer_id: existing.payer_id ?? undefined,
    p_category: existing.category ?? undefined,
    p_activity_id: existing.activity_id ?? undefined,
    p_spent_on: existing.spent_on ?? undefined,
  });

  if (error) return actionFailed("setExpenseLine", error);

  const { error: rateError } = await supabase
    .from("expenses")
    .update({ unit_cents: unitCents, quantity })
    .eq("id", parsed.data.expenseId);

  if (rateError) console.error("[setExpenseLine/rate]", rateError.message);

  revalidatePath(`/trips/${parsed.data.tripId}/budget`);
  const currency = await currencyOf(parsed.data.tripId);
  return {
    ok: true,
    // A row with nobody on the paying side now has a real total and still no
    // shares, which is a state worth naming: "nobody's share yet" alone would
    // read as though the multiplication had not happened.
    message:
      shares.length === 0
        ? `Priced at ${formatCents(total, currency)} — say who paid to split it.`
        : splitMessage(shares, roster, currency),
  };
}

const dateSchema = z.object({
  tripId: z.string().min(1),
  expenseId: z.string().min(1),
  /** An ISO date, or "" for the whole-trip column. */
  spentOn: z.string().trim(),
});

/**
 * Which day this cost belongs to — the board's one drag.
 *
 * A plain UPDATE, like the category and the note, and for the same reason:
 * moving an expense to another date changes no amount, produces no shares and
 * has nothing for a transaction to hold together. `update_expense` would
 * recompute a split that cannot have changed.
 *
 * **Empty means the whole trip, not "unknown".** `spent_on` is nullable and its
 * null is the flights, the rooms and the hired bikes — costs that belong to the
 * trip rather than to a day of it. That is why the board's first column leads
 * rather than trailing: it holds the largest money and the earliest decisions.
 *
 * Quick-add stamps today, which is right at the till and wrong the morning
 * after, so this is the correction people actually need — and dragging is how
 * it should cost, rather than opening a dialog to change one field.
 */
export async function setExpenseDate(
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  const parsed = parseForm(dateSchema, formData);
  if (!parsed.success) return parsed.state;

  const auth = await requireTripRole(parsed.data.tripId, ["owner", "editor", "viewer"]);
  if (!auth.ok) return auth.state;

  const open = await requireOpenBudget(parsed.data.tripId);
  if (!open.ok) return open.state;

  const existing = await readExpense(parsed.data.tripId, parsed.data.expenseId);
  if (!existing) return actionFailed("setExpenseDate/read", "expense not found");
  if (!mayChange(existing, auth)) return NOT_YOURS;

  const spentOn = parsed.data.spentOn === "" ? null : parsed.data.spentOn;
  // Checked here rather than left to Postgres: a malformed date comes back from
  // the column as `22007 invalid input syntax`, which is a 500 where a sentence
  // belongs. The board only ever posts its own column keys, so this guards the
  // hand-written request rather than the drag.
  if (spentOn !== null && !/^\d{4}-\d{2}-\d{2}$/.test(spentOn)) {
    return fieldError("spentOn", "Give a date as YYYY-MM-DD, or clear it.");
  }

  const supabase = await createClient();
  const { error } = await supabase
    .from("expenses")
    .update({ spent_on: spentOn })
    .eq("id", parsed.data.expenseId);

  if (error) return actionFailed("setExpenseDate", error);

  revalidatePath(`/trips/${parsed.data.tripId}/budget`);
  return {
    ok: true,
    message: spentOn === null ? "Moved to the whole trip." : "Moved.",
  };
}

const noteSchema = z.object({
  tripId: z.string().min(1),
  expenseId: z.string().min(1),
  /** "" removes it. */
  note: z.string().trim().max(500, "Keep the note short."),
});

/**
 * The "Ghi chú" column — "Dự kiến", "thuê của home", "ăn ít thôi không ngon".
 *
 * Free text with no rules attached, and a plain UPDATE for the same reason as
 * the category and the estimate: it changes no money, produces no shares, and
 * has nothing for a transaction to hold together.
 *
 * It is not the description. The description says what the money went on and
 * is what every list, export and bill prints; this is the aside beside it,
 * which is why it may be blank on almost every row without looking unfinished.
 */
export async function setExpenseNote(
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  const parsed = parseForm(noteSchema, formData);
  if (!parsed.success) return parsed.state;

  const auth = await requireTripRole(parsed.data.tripId, ["owner", "editor", "viewer"]);
  if (!auth.ok) return auth.state;

  const open = await requireOpenBudget(parsed.data.tripId);
  if (!open.ok) return open.state;

  const existing = await readExpense(parsed.data.tripId, parsed.data.expenseId);
  if (!existing) return actionFailed("setExpenseNote/read", "expense not found");
  if (!mayChange(existing, auth)) return NOT_YOURS;

  const supabase = await createClient();
  const { error } = await supabase
    .from("expenses")
    .update({ note: parsed.data.note === "" ? null : parsed.data.note })
    .eq("id", parsed.data.expenseId);

  if (error) return actionFailed("setExpenseNote", error);

  revalidatePath(`/trips/${parsed.data.tripId}/budget`);
  return {
    ok: true,
    message: parsed.data.note === "" ? "Note cleared." : "Note saved.",
  };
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

  const open = await requireOpenBudget(parsed.data.tripId);
  if (!open.ok) return open.state;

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

/** Where the category picker on a row files it. One column, nothing else touched. */
export async function setExpenseCategory(
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  const parsed = parseForm(categorySchema, formData);
  if (!parsed.success) return parsed.state;

  const auth = await requireTripRole(parsed.data.tripId, ["owner", "editor", "viewer"]);
  if (!auth.ok) return auth.state;

  const open = await requireOpenBudget(parsed.data.tripId);
  if (!open.ok) return open.state;

  const existing = await readExpense(parsed.data.tripId, parsed.data.expenseId);
  if (!existing) return actionFailed("setExpenseCategory/read", "expense not found");
  if (!mayChange(existing, auth)) return NOT_YOURS;

  // A plain UPDATE rather than the RPC: filing something under "Food" cannot
  // change what it cost or who owes it, so there is no split to recompute and
  // nothing for a transaction to hold together.
  const category = normaliseCategory(parsed.data.category);
  const supabase = await createClient();
  const { error } = await supabase
    .from("expenses")
    .update({ category })
    .eq("id", parsed.data.expenseId);

  if (error) return actionFailed("setExpenseCategory", error);

  revalidatePath(`/trips/${parsed.data.tripId}/budget`);
  return {
    ok: true,
    message: category === null ? "Filed under nothing." : `Filed under ${category}.`,
  };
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

  const open = await requireOpenBudget(parsed.data.tripId);
  if (!open.ok) return open.state;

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
