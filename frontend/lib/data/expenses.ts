import { createClient } from "@/lib/supabase/server";
import { UNCATEGORISED, categoryKey } from "@/lib/budget/categories";
import { inLedger } from "@/lib/budget/ledger";
import { logCause } from "@/lib/forms";
import { FUND_ID, calculateSettlements, type Settlement } from "@/lib/settlement";
import type {
  ExpenseWithShares,
  FundContribution,
  MemberBalance,
  MemberWithProfile,
  PaymentDetails,
  RecordedSettlement,
} from "@/lib/data/types";

/**
 * Budget reads (F6).
 *
 * Nothing here filters by user id — RLS scopes every table to trip members, the
 * same contract every other reader in lib/data/ relies on.
 *
 * Balances, the fund's standing and the settlement list are **derived on every
 * read** rather than stored. They are a function of rows that already exist,
 * and a stored copy would go wrong the first time an expense was edited. At
 * trip scale this is a loop over a few dozen rows.
 */

export async function listExpenses(
  tripId: string,
): Promise<ExpenseWithShares[]> {
  const supabase = await createClient();

  const { data, error } = await supabase
    .from("expenses")
    .select("*, payer:users!expenses_payer_id_fkey(*), shares:expense_shares(*)")
    .eq("trip_id", tripId)
    .order("spent_on", { ascending: false, nullsFirst: false })
    .order("created_at", { ascending: false });

  if (error) logCause("listExpenses", error);

  // `select("*")` returns whatever columns the database actually has, so on one
  // that has not had 20260808090000 applied these three are *absent* —
  // `undefined`, not `null`. Every check downstream is a null check, and
  // `undefined` passes none of them: the rate caption printed "NaN × undefined"
  // on every row, `rateMatchesTotal` compared NaN and marked every rate stale,
  // and the reveal-on-hover rule keyed on `=== null` so the broken chip was
  // pinned open. One missing migration, three visible failures. The caption is
  // three editable cells now (LineCells) and would divide `undefined` by 100
  // instead — a different NaN, the same missing guard.
  //
  // Normalising here rather than at each reader is the same call the budget
  // page makes with `trip.budget_cents ?? null`: the shape a component is
  // handed should not depend on which migrations have run.
  return (data ?? []).map((row) => ({
    ...row,
    unit_cents: row.unit_cents ?? null,
    quantity: row.quantity ?? 1,
    note: row.note ?? null,
  })) as unknown as ExpenseWithShares[];
}

export async function listFundContributions(
  tripId: string,
): Promise<FundContribution[]> {
  const supabase = await createClient();

  const { data, error } = await supabase
    .from("fund_contributions")
    .select("*, user:users!fund_contributions_user_id_fkey(*)")
    .eq("trip_id", tripId)
    .order("paid_on", { ascending: false, nullsFirst: false })
    .order("created_at", { ascending: false });

  if (error) logCause("listFundContributions", error);

  return (data ?? []) as unknown as FundContribution[];
}

/**
 * Transfers somebody has recorded as actually made.
 *
 * Ordered newest first, which is how the panel lists them — the useful question
 * about this table is "has anyone paid me back yet", not the full history.
 */
export async function listSettlements(
  tripId: string,
): Promise<RecordedSettlement[]> {
  const supabase = await createClient();

  const { data, error } = await supabase
    .from("settlements")
    .select(
      "*, fromUser:users!settlements_from_user_id_fkey(*), toUser:users!settlements_to_user_id_fkey(*)",
    )
    .eq("trip_id", tripId)
    .order("settled_on", { ascending: false, nullsFirst: false })
    .order("created_at", { ascending: false });

  if (error) logCause("listSettlements", error);

  return (data ?? []) as unknown as RecordedSettlement[];
}

/**
 * Where each of these people wants their money sent.
 *
 * **PARKED 2026-08-13 — no caller.** It was the budget page's last round trip
 * and the entire reason the settling-up panel streamed behind a Suspense
 * boundary; both went when the bank surface came off the screen. Kept because
 * the table and its policy are untouched and this is the read half of them.
 * See components/budget/payment-details-field.tsx.
 *
 * RLS on payment_details answers "do we share a trip", so this cannot return a
 * row for a stranger even if a wrong id were passed in — the filter below is
 * about asking a smaller question, not about safety.
 */
export async function listPaymentDetails(
  userIds: string[],
): Promise<Map<string, PaymentDetails>> {
  if (userIds.length === 0) return new Map();

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("payment_details")
    .select("*")
    .in("user_id", userIds);

  if (error) logCause("listPaymentDetails", error);

  return new Map((data ?? []).map((row) => [row.user_id, row as PaymentDetails]));
}

/** What is in the pot, and what has come out of it. */
export type FundState = {
  /** Everything paid in, across every top-up. */
  contributedCents: number;
  /** Everything the fund has paid for. */
  spentCents: number;
  /** What should still be sitting there. Goes negative when the pot is over-spent. */
  remainingCents: number;
};

/** One line behind a balance: which expense, and how much of it. */
export type BalanceLine = {
  expenseId: string;
  description: string;
  cents: number;
};

/**
 * The rows a person's `paid` and `owed` are made of.
 *
 * "Owed 480,000" is a number to be taken on faith, and the follow-up question
 * is always *which meals*. Nothing here is a new query — it is the same
 * expenses the page already loaded, indexed the other way round.
 */
export type BalanceBreakdown = {
  paid: BalanceLine[];
  owed: BalanceLine[];
};

/** What one date of the trip came to, for the strip above the ledger. */
export type DaySpend = {
  /** ISO date, or null for everything nobody dated. */
  date: string | null;
  cents: number;
  count: number;
};

/** What one category came to, for the breakdown under the spend meter. */
export type CategorySpend = {
  /** The folded key, for comparing — never compare the label. */
  key: string;
  /** The casing somebody actually typed, for printing. */
  label: string;
  cents: number;
  count: number;
};

export type TripBudget = {
  expenses: ExpenseWithShares[];
  contributions: FundContribution[];
  balances: MemberBalance[];
  /** What still needs to move — worked out from the balances on every read. */
  settlements: Settlement[];
  /**
   * What has already moved, because somebody said so.
   *
   * These are folded into the balances above, which is why the suggested list
   * shrinks as they arrive rather than repeating itself. Kept alongside so the
   * panel can show the history: a transfer that vanished without trace would
   * leave nobody able to check it happened.
   */
  recorded: RecordedSettlement[];
  /**
   * Totals per date, earliest first.
   *
   * **Nothing on screen reads this any more**, and it is kept deliberately
   * rather than deleted. The board computes its column totals from its own
   * state, because a drag has to move both headings the instant a card lands
   * and a server figure would sit wrong until the revalidation caught up. This
   * stays because it is the server's answer to the same question — the one a
   * CSV, a bill or a share view would want — and because deleting it would
   * throw away the rule (priced rows only, drafts included) that the board's
   * copy has to keep agreeing with.
   */
  byDay: DaySpend[];
  /** Totals per category, dearest first, for the breakdown. */
  byCategory: CategorySpend[];
  /** What each person's paid and owed figures are made of, keyed by user id. */
  breakdown: Record<string, BalanceBreakdown>;
  fund: FundState;
  /** Everything logged so far, drafts included, in hundredths. */
  totalCents: number;
  /**
   * Only what has actually been spent — the rows that are in the ledger.
   *
   * The difference from `totalCents` is the drafts, and keeping the two apart
   * is what lets the screen print "spent" and "planned" as two labelled numbers
   * instead of one number with a paragraph underneath explaining why it does
   * not match the balances. A draft with a price on it is a plan; it is real
   * enough to count toward what the trip will cost and not real enough to be
   * money that has left anybody's pocket.
   */
  spentCents: number;
  /** Everything that has been handed over between people, across all transfers. */
  settledTotalCents: number;
  /**
   * What the rows nobody has priced yet are guessed to come to.
   *
   * Only drafts count: an estimate on a row that has a real amount has already
   * done its job, and adding both would count the same intention twice.
   *
   * **This is not money and must never behave like it.** It touches none of the
   * three places that decide whether an expense carries shares — `inLedger`,
   * `sharesFor` and the `expense_shares_add_up` trigger — because a share with
   * no other half pushes the balances off zero and `calculateSettlements`
   * refuses the whole list. It exists so the screen can say what the plan comes
   * to before anybody has paid for any of it.
   */
  plannedCents: number;
  /** The average each person is in for. An average, not anybody's share. */
  perHeadCents: number;
  /** Who that average is over — the roster minus anyone who said they're out. */
  headcount: number;
  /** Expenses still missing an amount or a paying side. */
  draftCount: number;
};

/**
 * The whole budget screen in one pass.
 *
 * Takes the roster it was given rather than reading it again: every trip page
 * already holds it from getTripContext, and balances need it anyway — a member
 * who has neither paid nor owed anything still belongs in the list, and nothing
 * in the expense rows would mention them.
 */
export async function getTripBudget(
  tripId: string,
  members: MemberWithProfile[],
): Promise<TripBudget> {
  const [expenses, contributions, recorded] = await Promise.all([
    listExpenses(tripId),
    listFundContributions(tripId),
    listSettlements(tripId),
  ]);

  const paid = new Map<string, number>();
  const owed = new Map<string, number>();
  const settled = new Map<string, number>();
  const add = (into: Map<string, number>, id: string, cents: number) =>
    into.set(id, (into.get(id) ?? 0) + cents);

  let fundSpent = 0;

  // Indexed the other way round from the ledger, so a balance row can be opened
  // up into the expenses that produced it. Built in the same pass rather than a
  // second one: everything it needs is already in hand here.
  const breakdown: Record<string, BalanceBreakdown> = {};
  const linesOf = (id: string) =>
    (breakdown[id] ??= { paid: [], owed: [] });

  for (const expense of expenses) {
    if (!inLedger(expense)) continue;

    if (expense.paid_from === "fund") {
      fundSpent += expense.amount_cents ?? 0;
      add(paid, FUND_ID, expense.amount_cents ?? 0);
    } else {
      add(paid, expense.payer_id!, expense.amount_cents ?? 0);
      linesOf(expense.payer_id!).paid.push({
        expenseId: expense.id,
        description: expense.description,
        cents: expense.amount_cents ?? 0,
      });
    }

    for (const share of expense.shares) {
      add(owed, share.user_id, share.amount_cents);
      // A share of zero is legal and meaningful in the table — "counted in,
      // owes nothing" — but as a line in a list it is noise.
      if (share.amount_cents > 0) {
        linesOf(share.user_id).owed.push({
          expenseId: expense.id,
          description: expense.description,
          cents: share.amount_cents,
        });
      }
    }
  }

  // Paying into the pot is the same two entries as any other payment: you are
  // out the money, and the fund owes it to you. That is the whole reason the
  // fund needs no arithmetic of its own.
  let contributed = 0;
  for (const contribution of contributions) {
    contributed += contribution.amount_cents;
    add(paid, contribution.user_id, contribution.amount_cents);
    add(owed, FUND_ID, contribution.amount_cents);
    linesOf(contribution.user_id).paid.push({
      expenseId: contribution.id,
      description: "Into the fund",
      cents: contribution.amount_cents,
    });
  }

  // A transfer that has been made is two entries, exactly like a contribution:
  // whoever handed the money over is that much less in debt, and whoever took
  // it is that much less owed. Which is the entire feature — the suggested list
  // below is recomputed from these balances, so a debt that has been paid stops
  // being suggested without anything anywhere knowing what "paid off" means.
  let settledTotal = 0;
  let fundSettled = false;
  for (const transfer of recorded) {
    settledTotal += transfer.amount_cents;
    const from = transfer.from_party === "fund" ? FUND_ID : transfer.from_user_id!;
    const to = transfer.to_party === "fund" ? FUND_ID : transfer.to_user_id!;
    if (from === FUND_ID || to === FUND_ID) fundSettled = true;
    add(settled, from, transfer.amount_cents);
    add(settled, to, -transfer.amount_cents);
  }

  const standing = (id: string) =>
    (paid.get(id) ?? 0) - (owed.get(id) ?? 0) + (settled.get(id) ?? 0);

  // Roster order, so the budget lists people the same way the roster does.
  const balances: MemberBalance[] = members.map((member) => ({
    user: member.user,
    userId: member.user_id,
    paid: paid.get(member.user_id) ?? 0,
    owed: owed.get(member.user_id) ?? 0,
    settled: settled.get(member.user_id) ?? 0,
    net: standing(member.user_id),
  }));

  // Someone who paid or owed and has since been removed from the trip. Their
  // rows survive on purpose (money references users, not trip_members), so they
  // have to appear here or the balances would not sum to zero and
  // calculateSettlements would refuse them.
  for (const userId of new Set([...paid.keys(), ...owed.keys(), ...settled.keys()])) {
    if (userId === FUND_ID) continue;
    if (balances.some((b) => b.userId === userId)) continue;
    balances.push({
      user: null,
      userId,
      paid: paid.get(userId) ?? 0,
      owed: owed.get(userId) ?? 0,
      settled: settled.get(userId) ?? 0,
      net: standing(userId),
    });
  }

  const netById: Record<string, number> = Object.fromEntries(
    balances.map((b) => [b.userId, b.net]),
  );
  // Only when the pot has been touched at all. An untouched fund at zero would
  // otherwise show up as a participant on a trip that never used one.
  if (contributed > 0 || fundSpent > 0 || fundSettled) {
    netById[FUND_ID] = fundSpent - contributed + (settled.get(FUND_ID) ?? 0);
  }

  let settlements: Settlement[] = [];
  try {
    settlements = calculateSettlements(netById);
  } catch (cause) {
    // calculateSettlements throws when the balances do not sum to zero, which
    // means a row reached the database whose shares do not add up. The list of
    // expenses above is still true and still worth showing, so the page
    // degrades to "no settlement" rather than a crash — and the reason lands in
    // the log where somebody can find it.
    logCause("getTripBudget:settlements", cause);
  }

  const totalCents = expenses.reduce((total, e) => total + (e.amount_cents ?? 0), 0);
  const spentCents = expenses.reduce(
    (total, e) => total + (inLedger(e) ? (e.amount_cents ?? 0) : 0),
    0,
  );
  // Somebody who has said they are not coming is not sharing the cost, so
  // averaging over them would understate what everyone else is in for. NULL
  // attendance still counts: not having answered is not the same as being out.
  const headcount = members.filter((m) => m.attendance !== "no").length;

  // Priced rows, drafts included, which is what the hero total counts too — a
  // strip that disagreed with the number above it would be read as a bug rather
  // than as a distinction. Undated rows collect under a null key instead of
  // being dropped: "we spent this and nobody knows which day" is information.
  const dayTotals = new Map<string | null, { cents: number; count: number }>();
  for (const expense of expenses) {
    if (expense.amount_cents === null) continue;
    const key = expense.spent_on;
    const entry = dayTotals.get(key) ?? { cents: 0, count: 0 };
    entry.cents += expense.amount_cents;
    entry.count += 1;
    dayTotals.set(key, entry);
  }
  const byDay: DaySpend[] = [...dayTotals.entries()]
    .map(([date, entry]) => ({ date, ...entry }))
    .sort((a, b) => {
      if (a.date === null) return 1;
      if (b.date === null) return -1;
      return a.date.localeCompare(b.date);
    });

  // The same rows the strip counts, cut the other way. Keyed through
  // categoryKey and never through the raw string: the column is free text, so
  // "Food" and "food" are one section everywhere else on this page and two
  // segments here would be the bug that categoryKey exists to prevent. The
  // label kept is the first casing seen, matching categorySections.
  const categoryTotals = new Map<
    string,
    { label: string; cents: number; count: number }
  >();
  for (const expense of expenses) {
    if (expense.amount_cents === null) continue;
    const key = categoryKey(expense.category);
    const entry = categoryTotals.get(key) ?? {
      label: expense.category?.trim() || UNCATEGORISED,
      cents: 0,
      count: 0,
    };
    entry.cents += expense.amount_cents;
    entry.count += 1;
    categoryTotals.set(key, entry);
  }
  const uncategorisedKey = categoryKey(UNCATEGORISED);
  const byCategory: CategorySpend[] = [...categoryTotals.entries()]
    .map(([key, entry]) => ({ key, ...entry }))
    .sort((a, b) => {
      // Unfiled last whatever it comes to. It is a to-do rather than a finding,
      // and leading the breakdown with it would say nothing about the trip.
      if (a.key === uncategorisedKey) return 1;
      if (b.key === uncategorisedKey) return -1;
      return b.cents - a.cents;
    });

  // Guesses on rows nobody has priced. Deliberately not folded into
  // totalCents — see the note on TripBudget.plannedCents.
  const plannedCents = expenses.reduce(
    (total, e) => total + (e.amount_cents === null ? (e.estimated_cents ?? 0) : 0),
    0,
  );

  return {
    expenses,
    contributions,
    balances,
    settlements,
    recorded,
    byDay,
    byCategory,
    breakdown,
    fund: {
      contributedCents: contributed,
      spentCents: fundSpent,
      // Money the fund has handed back comes out of the pot as surely as money
      // it spent. `settled` is signed from the payer's side, so the fund's
      // entry is positive when it paid somebody and this subtracts it.
      remainingCents: contributed - fundSpent - (settled.get(FUND_ID) ?? 0),
    },
    totalCents,
    spentCents,
    settledTotalCents: settledTotal,
    plannedCents,
    headcount,
    perHeadCents: headcount > 0 ? Math.round(totalCents / headcount) : 0,
    draftCount: expenses.filter((e) => !inLedger(e)).length,
  };
}
