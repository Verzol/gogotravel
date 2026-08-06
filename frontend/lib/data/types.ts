import type { TripRole } from "@/lib/auth/roles";
import type { Tables } from "@/types/database";

/** A trip as the dashboard shows it: the row plus the viewer's own standing. */
export type TripSummary = Tables<"trips"> & {
  role: TripRole;
  memberCount: number;
  dayCount: number;
};

/** A trip page's context: the row, the viewer's role, and the roster. */
export type TripContext = {
  trip: Tables<"trips">;
  role: TripRole;
  members: MemberWithProfile[];
};

/** A membership joined to the profile it points at. */
export type MemberWithProfile = Tables<"trip_members"> & {
  user: Tables<"users">;
};

/** A day with its activities already sorted for the rail. */
export type DayWithActivities = Tables<"days"> & {
  activities: Tables<"activities">[];
};

/** An invite plus its derived state, so the UI never recomputes the rules. */
export type InviteWithState = Tables<"trip_invites"> & {
  state: "live" | "revoked" | "expired";
};

/**
 * An expense with who owed what, which is the only way it means anything.
 *
 * `shares` is empty for a draft — an expense still missing its amount or the
 * side that paid. It counts toward the trip total but not toward balances; see
 * `inLedger` in lib/data/expenses.ts, which is the single place that decides.
 */
export type ExpenseWithShares = Tables<"expenses"> & {
  payer: Tables<"users"> | null;
  shares: Tables<"expense_shares">[];
};

/** Money somebody put into the common pot, with the profile to name them. */
export type FundContribution = Tables<"fund_contributions"> & {
  user: Tables<"users"> | null;
};

/**
 * A transfer that actually happened, with both profiles to name it.
 *
 * Either end may be the fund, in which case that side's profile is null and
 * its `*_party` column says why. Not to be confused with `Settlement` in
 * lib/settlement.ts, which is a *suggested* transfer worked out from the
 * balances — this is the record that somebody made one.
 */
export type RecordedSettlement = Tables<"settlements"> & {
  fromUser: Tables<"users"> | null;
  toUser: Tables<"users"> | null;
};

/** Where to send somebody their money back. Absent until they fill it in. */
export type PaymentDetails = Tables<"payment_details">;

/**
 * What one person is up or down, with the profile to name them.
 *
 * `net` is paid − owed in integer hundredths: positive means the trip owes
 * them. Everyone on the roster gets a row, including a net of zero — settled
 * up is a fact worth showing, and dropping those rows would make somebody
 * vanish from the budget the moment they came out even.
 */
export type MemberBalance = {
  user: Tables<"users"> | null;
  userId: string;
  paid: number;
  owed: number;
  /**
   * Transfers between people, signed: positive for money handed over, negative
   * for money received.
   *
   * Kept out of `paid` on purpose. Paying somebody back is not paying for
   * something, and folding it into `paid` would inflate a number the row shows
   * as "what they put in for the trip" — the one figure a person can check
   * against their own memory.
   */
  settled: number;
  net: number;
};
