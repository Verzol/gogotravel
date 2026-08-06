import type { Metadata } from "next";

import { BalancePanel, type TransferView } from "@/components/budget/balance-panel";
import { BudgetExport } from "@/components/budget/budget-export";
import { BudgetRail } from "@/components/budget/budget-rail";
import { DepositPanel } from "@/components/budget/deposit-panel";
import { ExpenseBoard } from "@/components/budget/expense-board";
import { ExpenseDialog } from "@/components/budget/expense-dialog";
import { FundPanel } from "@/components/budget/fund-panel";
import { PaymentDetailsField } from "@/components/budget/payment-details-field";
import { SpendMeter } from "@/components/budget/spend-meter";
import { SectionLabel } from "@/components/shared/page-header";
import { canManageTrip } from "@/lib/auth/roles";
import { requireUser } from "@/lib/auth/session";
import { settlementSummary } from "@/lib/budget/export";
import { renderQrSvg } from "@/lib/budget/qr";
import { bankName, vietQrPayload } from "@/lib/budget/vietqr";
import { getTripBudget, listPaymentDetails } from "@/lib/data/expenses";
import { getTripContext, listTripActivities } from "@/lib/data/trips";
import { displayNameOf } from "@/lib/auth/display";
import { FUND_ID } from "@/lib/settlement";
import { daysUntil, todayISO } from "@/lib/trips/schedule";

export const metadata: Metadata = { title: "Budget" };

/**
 * F6 — what everyone paid, what everyone owes, and the shortest way to settle.
 *
 * Nothing on this page is stored: the fund's standing, the balances and the
 * settlement list are all derived from the rows on every read
 * (lib/data/expenses.ts). Logging is open to viewers too — a viewer who paid
 * for lunch is still owed for it.
 *
 * There is no empty state and no "add" button leading the page. The quick-add
 * box inside every category *is* the empty state: on a trip with nothing logged
 * the screen is five labelled boxes waiting to be typed into, which says what
 * to do more plainly than a paragraph explaining it would.
 *
 * **The money lives beside the ledger, not around it** — see BudgetRail for why
 * the rail sticks on a wide screen and folds on a narrow one.
 */
export default async function BudgetPage({
  params,
}: {
  params: Promise<{ tripId: string }>;
}) {
  const { tripId } = await params;
  const [user, { trip, role, members }] = await Promise.all([
    requireUser(),
    getTripContext(tripId),
  ]);

  const [budget, activities] = await Promise.all([
    getTripBudget(tripId, members),
    listTripActivities(tripId),
  ]);
  const currency = trip.currency;
  const isOrganizer = canManageTrip(role);
  const mine = budget.balances.find((b) => b.userId === user.id);
  const fundUsed = budget.fund.contributedCents > 0 || budget.fund.spentCents > 0;

  /**
   * How long the pot lasts at the rate it has been emptying.
   *
   * Worked out here rather than in the panel because "today" has to be one
   * date. A client component would compute it from the *viewer's* clock, and
   * the server's answer and the browser's would differ across a timezone — the
   * same hydration mismatch the pinned locales in lib/format.ts exist to
   * prevent (REG-12).
   *
   * Null whenever there is nothing honest to say: before the trip starts, and
   * before anything has come out of the fund.
   */
  const elapsedDays = trip.start_date
    ? Math.floor(-daysUntil(trip.start_date, todayISO())) + 1
    : 0;
  const fundDaysLeft =
    elapsedDays > 0 && budget.fund.spentCents > 0 && budget.fund.remainingCents > 0
      ? budget.fund.remainingCents / (budget.fund.spentCents / elapsedDays)
      : null;

  // Balances are worth showing the moment any money has moved, and money moves
  // through the fund as well as through expenses. Gating this on the expense
  // count alone hid the whole panel on a trip where everyone had chipped into
  // the pot and nothing had been bought yet — while the viewer's own standing,
  // computed from those very contributions, sat on screen saying they were owed
  // several hundred thousand. Two halves of one page disagreeing.
  const anyMoney = budget.totalCents > 0 || budget.fund.contributedCents > 0;

  // `?? null` rather than the column straight: the trip row is read with
  // `select("*")`, so on a database that has not had 20260805110000 applied the
  // property is *absent* — undefined, not null. Every "has a target" check on
  // this page is a null check, and undefined would pass all of them and print a
  // formatted NaN. This makes a missing column mean "no target set", which is
  // the honest reading of it.
  const budgetCents = trip.budget_cents ?? null;
  const depositCents = trip.deposit_per_head_cents ?? null;

  const nameById = new Map<string, string>([
    [FUND_ID, "The fund"],
    ...budget.balances.map((b) => [b.userId, displayNameOf(b.user)] as [string, string]),
  ]);

  /**
   * The bank QR for each suggested transfer, drawn here rather than in the
   * browser.
   *
   * Two reasons, both in lib/budget/qr.ts: the encoder is dead weight in a
   * client bundle, and the account number behind the picture has no business
   * being shipped to every member's browser when only the pixels are needed.
   *
   * Only where it can mean something — the payee has filled in an account, and
   * the trip is in VND, which is the one currency VietQR speaks. Anything else
   * gets no QR rather than a code that no banking app will accept.
   */
  const payees = budget.settlements
    .map((transfer) => transfer.to)
    .filter((id) => id !== FUND_ID);
  // The viewer's own id rides along so the "where people pay you" control at
  // the bottom of the panel can show what is already stored, without a second
  // round trip for one row.
  const details = await listPaymentDetails([...new Set([...payees, user.id])]);

  const settlements: TransferView[] = await Promise.all(
    budget.settlements.map(async (transfer) => {
      const account = transfer.to === FUND_ID ? undefined : details.get(transfer.to);
      if (!account || currency !== "VND") return { ...transfer, qr: null };

      const payload = vietQrPayload({
        bankBin: account.bank_code,
        accountNumber: account.account_number,
        amountCents: transfer.amountCents,
        note: trip.name,
      });
      const svg = payload ? await renderQrSvg(payload) : null;

      return {
        ...transfer,
        qr: svg
          ? {
              svg,
              bank: bankName(account.bank_code),
              account: account.account_number,
              holder: account.account_holder,
            }
          : null,
      };
    }),
  );

  const summary = settlementSummary({
    tripName: trip.name,
    settlements: budget.settlements,
    nameById,
    currency,
  });

  const myDetails = details.get(user.id);

  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_19rem] lg:items-start lg:gap-8">
      <BudgetRail
        totalCents={budget.totalCents}
        budgetCents={budgetCents}
        fundRemainingCents={budget.fund.remainingCents}
        showFund={fundUsed}
        yourNet={mine?.net ?? null}
        currency={currency}
      >
        <SpendMeter
          tripId={tripId}
          totalCents={budget.totalCents}
          spentCents={budget.spentCents}
          budgetCents={budgetCents}
          draftCount={budget.draftCount}
          currency={currency}
          canEdit={isOrganizer}
        />

        <DepositPanel
          tripId={tripId}
          depositPerHeadCents={depositCents}
          members={members}
          contributions={budget.contributions}
          currency={currency}
          viewerId={user.id}
          canEdit={isOrganizer}
        />

        <FundPanel
          tripId={tripId}
          fund={budget.fund}
          contributions={budget.contributions}
          members={members}
          currency={currency}
          viewerId={user.id}
          isOrganizer={isOrganizer}
          daysLeft={fundDaysLeft}
        />

        {anyMoney && (
          <section className="grid gap-2 rounded-xl border border-border bg-card p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <SectionLabel>Settling up</SectionLabel>
              <BudgetExport tripId={tripId} summary={summary} />
            </div>
            <BalancePanel
              tripId={tripId}
              balances={budget.balances}
              settlements={settlements}
              recorded={budget.recorded}
              breakdown={budget.breakdown}
              currency={currency}
              viewerId={user.id}
              isOrganizer={isOrganizer}
            />
            {budget.settlements.length === 0 && (
              <p className="text-xs text-muted-foreground">
                Everyone is square — nothing to transfer.
              </p>
            )}
            <PaymentDetailsField
              tripId={tripId}
              bankCode={myDetails?.bank_code ?? null}
              accountNumber={myDetails?.account_number ?? null}
              accountHolder={myDetails?.account_holder ?? null}
            />
          </section>
        )}
      </BudgetRail>

      <div className="grid gap-3 lg:order-1">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <SectionLabel>Where the money went</SectionLabel>
          {/* The long way round, for uneven splits and back-dating. The quick
              box in every section covers everything else. */}
          <ExpenseDialog
            tripId={tripId}
            members={members}
            activities={activities}
            currency={currency}
            viewerId={user.id}
          />
        </div>

        <ExpenseBoard
          tripId={tripId}
          expenses={budget.expenses}
          members={members}
          activities={activities}
          byDay={budget.byDay}
          currency={currency}
          viewerId={user.id}
          isOrganizer={isOrganizer}
        />
      </div>
    </div>
  );
}
