import type { Metadata } from "next";
import { ArrowLeftRight } from "lucide-react";

import { BalancePanel } from "@/components/budget/balance-panel";
import { BudgetExport } from "@/components/budget/budget-export";
import { MoneyBar } from "@/components/budget/money-bar";
import { CloseBookButton, ClosedBanner } from "@/components/budget/close-book";
import { ExpenseBoard } from "@/components/budget/expense-board";
import { PANEL, PanelHead } from "@/components/budget/panel-head";
import { PotPanel } from "@/components/budget/pot-panel";
import { SpendMeter } from "@/components/budget/spend-meter";
import { canManageTrip } from "@/lib/auth/roles";
import { requireUser } from "@/lib/auth/session";
import { settlementSummary } from "@/lib/budget/export";
import { getTripBudget } from "@/lib/data/expenses";
import { getTripContext, listTripActivities } from "@/lib/data/trips";
import { daysUntil, todayISO, tripPhase } from "@/lib/trips/schedule";

export const metadata: Metadata = { title: "Budget" };

/**
 * F6 — what everyone paid, what everyone owes, and the shortest way to settle.
 *
 * Nothing on this page is stored: the fund's standing, the balances and the
 * settlement list are all derived from the rows on every read
 * (lib/data/expenses.ts). Logging is open to viewers too — a viewer who paid
 * for lunch is still owed for it.
 *
 * **The page is a bar, a board, and a rail.** The bar carries the three figures
 * this tab gets opened for and stays pinned; the board is every category of
 * spending as a band; the rail down the right is the detail behind the bar's
 * numbers.
 *
 * That shape took four passes to find, and the order inside the rail is the part
 * worth keeping. The panels first stacked in the order the features were built —
 * spend meter, deposits, fund, and then, fourth and last, who owes whom. The
 * 2026-08-06 pass fixed it to settling up, the pot, the budget: how often the
 * question is asked, not when it was written. The 2026-08-08 board then took the
 * width, because nineteen rem of rail left room for three *day* columns on a
 * screen whose argument was seeing every day at once, so the panels moved
 * underneath.
 *
 * The rail is back because that objection died with the day columns. A category
 * band is full-width and stacks down the page; it does not compete with a rail
 * for horizontal room, and the panels are worth more beside the ledger than
 * below it. What does not come back is the rail's own `overflow-y-auto`, which
 * had put a second scrollbar inside a page that already scrolled and hidden
 * everything under its fold. The rail scrolls with the page; `MoneyBar` is the
 * thing that stays pinned.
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

  /**
   * The book is closed, so the page stops offering to write in it.
   *
   * Every writing surface below is gated on this rather than left enabled to be
   * refused: `requireOpenBudget` and the trigger behind it will refuse anyway,
   * and a control that is shown and then refused is worse than one that was
   * never there — the same rule the row's pencil follows for permissions.
   *
   * `?? null` for the same reason as the two columns above it: on a database
   * that has not had 20260807090000 applied the property is absent, and
   * `undefined` must read as "open" rather than as a truthy timestamp.
   */
  const closedAt = trip.budget_closed_at ?? null;
  const closed = closedAt !== null;

  // Offered only once it is true: the trip is over and the settlement list has
  // nothing left in it. A "close the book" button on a trip that is still
  // running is a button that is usually wrong to press, and those get ignored.
  const canClose =
    !closed &&
    isOrganizer &&
    tripPhase(trip, todayISO()) === "past" &&
    budget.settlements.length === 0;

  const summary = settlementSummary({
    tripName: trip.name,
    balances: budget.balances,
    currency,
  });

  return (
    <div className="grid gap-6">
      {/* Below `xl` only. At `xl` the rail is beside the board and its first
          panel is pinned, so this strip would be the same three figures twice.
          Below it the rail sits *under* the board, which is exactly where the
          total must not be — so the strip is what carries it there. */}
      <MoneyBar
        className="xl:hidden"
        spentCents={budget.spentCents}
        totalCents={budget.totalCents}
        budgetCents={budgetCents}
        fundRemainingCents={budget.fund.remainingCents}
        showFund={fundUsed}
        yourNet={mine?.net ?? null}
        currency={currency}
      />

      {/* Leads everything. Every writing surface below has gone, and somebody
          who does not know why will read that as broken — so the explanation
          arrives before the absence does. */}
      {closedAt && (
        <ClosedBanner
          tripId={tripId}
          closedOn={closedAt}
          canReopen={isOrganizer}
        />
      )}

      {/* The ledger and the rail beside it. Below `xl` the rail simply stacks
          under the board — one DOM, nothing rendered twice. The rail is not
          sticky and gets no scroll region of its own: that pairing is what made
          the old rail unusable, and MoneyBar above is already pinned. */}
      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_18rem] xl:items-start">
        <ExpenseBoard
          tripId={tripId}
          expenses={budget.expenses}
          members={members}
          activities={activities}
          currency={currency}
          viewerId={user.id}
          isOrganizer={isOrganizer}
          closed={closed}
        />

        {/* **The trip total leads, and the whole column freezes.** The order
            overrules the 2026-08-06 one (settling up, the pot, the budget — how
            often the question gets asked) for the first slot only, and for a
            reason that beats it: the total is not a question anybody asks, it
            is the number the tab is named after and wants in view the whole
            time. Behind it, **the pot then settling up** — the 2026-08-06 order
            had those two the other way round on "how often is this asked", which
            was measured at the end of a trip. For the rest of a trip the live
            question is the kitty: who has chipped in, who has not, and does the
            organizer need to chase anyone. It is also the only panel with a
            checklist somebody works through.

            **Sticky belongs on the column, never on one panel inside it.** It
            was on `SpendMeter` alone for half an hour and read as broken: the
            meter pinned, the pot and the settling-up panel kept scrolling, and
            a panel has a solid `bg-card`, so they went *underneath* it. Sticky
            only holds an element against its own scrolling parent — the
            siblings are not its parent.

            The rail therefore gets a bounded height and `overflow-y-auto`,
            which is the thing cut on 2026-08-06 for putting a second scrollbar
            inside a page that already scrolled. That objection is answered
            rather than ignored: `auto` shows nothing at all until the rail is
            genuinely taller than the screen, and back then the rail was *always*
            a scroll region. A frozen column that cannot reach its own bottom is
            the worse of the two. */}
        <aside className="grid content-start gap-4 xl:sticky xl:top-16 xl:max-h-[calc(100vh-5rem)] xl:overflow-y-auto">
          <SpendMeter
            tripId={tripId}
            totalCents={budget.totalCents}
            spentCents={budget.spentCents}
            plannedCents={budget.plannedCents}
            budgetCents={budgetCents}
            byCategory={budget.byCategory}
            headcount={budget.headcount}
            draftCount={budget.draftCount}
            currency={currency}
            canEdit={isOrganizer}
          />

          {/* **The pot sits second, above settling up (2026-08-13).** The
              2026-08-06 order was settling up, the pot, the budget — how often
              each question gets asked — and it was right about settling up
              being the most asked *at the end of a trip*. The pot is the
              question asked for all the rest of it: who has chipped in, who
              has not, and does the organizer need to chase anybody. It is also
              the only panel with a checklist somebody ticks through, where
              settling up is read once the spending is done. Reading order now
              follows the trip's own order — what it cost, what is in the
              kitty, and only then how to square up.

              Rendered unconditionally, even on a trip with an empty pot: the
              top-up box inside it is the only way a fund ever starts, and the
              deposit field beside it is the only way a target gets set. Gating
              it on "the fund has been used" would hide the door behind the
              room — which also means it is now the panel that is always there,
              in the slot above one that comes and goes with `anyMoney`. */}
          <PotPanel
            tripId={tripId}
            fund={budget.fund}
            contributions={budget.contributions}
            members={members}
            depositPerHeadCents={depositCents}
            currency={currency}
            viewerId={user.id}
            isOrganizer={isOrganizer}
            daysLeft={fundDaysLeft}
            closed={closed}
          />

          {anyMoney && (
            <section className={PANEL}>
              <PanelHead
                icon={ArrowLeftRight}
                action={<BudgetExport tripId={tripId} summary={summary} />}
              >
                Settling up
              </PanelHead>
              {/* **Nothing streams here any more, and the boundary went with
                  the reason for it (2026-08-13).** `SettlingUp` was an async
                  wrapper that existed for exactly one query — `listPaymentDetails`,
                  which could not start until the settlement list existed and so
                  was the last round trip on the page. With the bank QR and the
                  payment-details field parked, that query has no caller, the
                  wrapper awaited nothing, and a Suspense boundary around
                  synchronous JSX is ceremony that costs a skeleton to keep
                  measured. `BalancePanel` renders straight from `getTripBudget`,
                  which has already resolved by the time this line is reached.

                  Reinstating the QR means putting the boundary back with it —
                  it was never about the balances. */}
              <BalancePanel
                tripId={tripId}
                balances={budget.balances}
                recorded={budget.recorded}
                breakdown={budget.breakdown}
                currency={currency}
                viewerId={user.id}
                isOrganizer={isOrganizer}
                closed={closed}
              />
              {/* The last step of the journey, at the end of the panel that
                  completes it. Where people are already looking when they have
                  finished squaring up. */}
              {canClose && <CloseBookButton tripId={tripId} />}
            </section>
          )}
        </aside>
      </div>
    </div>
  );
}
