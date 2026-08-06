/**
 * Suite K — budget, the fund, and settlement (docs/05-Test-Plan.md §11).
 *
 * K rather than the next letter after J: A–I are the existing sections and J is
 * the automation map in §12, so Budget takes the first free one.
 *
 * Most of these run on a solo trip and are cheap. The ones that need a second
 * person open a second browser context and are the expensive ones — the same
 * shape as suite D, and the reason the worker cap keeps coming down.
 *
 * The arithmetic is the thing under test, not the layout: the shares of an
 * expense must add up to it, balances must sum to zero, and settling n
 * participants must take at most n − 1 transfers (docs/03-Architecture.md §6.3).
 * The fund counts as a participant, which is what makes an end-of-trip refund
 * fall out of the same greedy pass rather than needing a rule of its own.
 */
import { expect, test, type Page } from "@playwright/test";

import { STORAGE_STATE } from "../../playwright.config";
import { account } from "../support/env";
import {
  EXPENSE_ROW,
  addExpense,
  addToFund,
  createTrip,
  deleteTrip,
  dialog,
  expenseCard,
  joinAs,
  openDialog,
  quickAdd,
  section,
} from "../support/fixtures";

const BALANCE_ROW = '[data-testid="balance-row"]';
const SETTLEMENT_ROW = '[data-testid="settlement-row"]';

test.describe("budget", () => {
  test.use({ storageState: STORAGE_STATE.owner });
  test.skip(!account("owner"), "Needs E2E_OWNER_EMAIL / E2E_OWNER_PASSWORD.");

  const second = account("viewer");

  test("TC-K01 an expense is logged and counted in the total", async ({ page }) => {
    test.slow();
    const trip = await createTrip(page, "Budget basics");

    try {
      await page.goto(`/trips/${trip.id}/budget`);
      // No empty state to assert: the starter sections and their boxes *are*
      // the empty state, which is the whole point of the screen.
      await expect(section(page, "Food")).toBeVisible();

      await addExpense(page, trip.id, {
        description: "Dinner at Bún Bò Huế",
        amount: "42.50",
      });
      await addExpense(page, trip.id, { description: "Grab to the airport", amount: "7.50" });

      await expect(page.locator(EXPENSE_ROW)).toHaveCount(2);

      // The total is the sum, not the last one logged. Read off the tile rather
      // than the page: "50.00" also appears in the balances, so a bare text
      // match asserts nothing about which number is which.
      await expect(page.getByTestId("budget-total")).toContainText("50.00");

      await page.reload();
      await expect(page.locator(EXPENSE_ROW)).toHaveCount(2);
    } finally {
      await deleteTrip(page, trip.id, trip.name);
    }
  });

  test("TC-K02 a custom split that does not add up is refused, and says by how much", async ({
    page,
  }) => {
    test.slow();
    const trip = await createTrip(page, "Custom split");

    try {
      await page.goto(`/trips/${trip.id}/budget`);
      await openDialog(page, "Add an expense", "What for");
      // Scoped: the fund panel behind the dialog has an "Amount" of its own.
      const form = dialog(page);
      await form.getByLabel("What for").fill("Boat hire");
      await form.getByLabel(/^Amount/).fill("30.00");
      await form.getByLabel("Split").selectOption("custom");

      // Only the organizer is on this trip, so one box holds the whole bill —
      // and a short one is short by a knowable amount.
      await form.getByPlaceholder("0.00").last().fill("20.00");
      await form.getByRole("button", { name: "Add expense" }).click();

      // Named, not "invalid": ten short is a fact the person can act on. And
      // said once — the banner points at the field, the field explains.
      await expect(page.getByText(/leaves 10 unaccounted for/)).toHaveCount(1);
      await expect(page.locator(EXPENSE_ROW)).toHaveCount(0);

      // A refusal must not empty the form. React resets a `<form action={…}>`
      // once the action returns, refused or not, which is why this dialog
      // controls every field and submits by hand instead. The Split line is the
      // one that caught it: controlling the fields alone left the select
      // reading "equal" over the custom amounts it was still showing.
      await expect(form.getByLabel(/^Amount/)).toHaveValue("30.00");
      await expect(form.getByLabel("What for")).toHaveValue("Boat hire");
      await expect(form.getByLabel("Split")).toHaveValue("custom");

      // And the same form saves once it balances, so the refusal was about the
      // arithmetic rather than the split type.
      await form.getByPlaceholder("0.00").last().fill("30.00");
      await form.getByRole("button", { name: "Add expense" }).click();
      await expect(page.locator(EXPENSE_ROW)).toHaveCount(1);
    } finally {
      await deleteTrip(page, trip.id, trip.name);
    }
  });

  test("TC-K03 an expense can be edited and the total follows", async ({ page }) => {
    test.slow();
    const trip = await createTrip(page, "Edit expense");

    try {
      await addExpense(page, trip.id, { description: "Hotel", amount: "100.00" });
      await expect(page.getByTestId("budget-total")).toContainText("100.00");

      await page.getByRole("button", { name: "Edit Hotel" }).click();
      await dialog(page).getByLabel(/^Amount/).fill("120.00");
      await dialog(page).getByLabel("What for").fill("Hotel, two nights");
      await dialog(page).getByRole("button", { name: "Save changes" }).click();

      await expect(expenseCard(page, "Hotel, two nights")).toHaveCount(1);
      await expect(page.getByTestId("budget-total")).toContainText("120.00");

      await page.reload();
      await expect(page.getByTestId("budget-total")).toContainText("120.00");
    } finally {
      await deleteTrip(page, trip.id, trip.name);
    }
  });

  test("TC-K04 deleting an expense takes it off the total", async ({ page }) => {
    test.slow();
    const trip = await createTrip(page, "Delete expense");

    try {
      await addExpense(page, trip.id, { description: "Snorkel gear", amount: "25.00" });
      await addExpense(page, trip.id, { description: "Beers", amount: "15.00" });
      await expect(page.getByTestId("budget-total")).toContainText("40.00");

      await page.getByRole("button", { name: "Delete Beers" }).click();
      await page.getByRole("button", { name: "Delete" }).last().click();

      await expect(page.locator(EXPENSE_ROW)).toHaveCount(1);
      await expect(page.getByTestId("budget-total")).toContainText("25.00");
    } finally {
      await deleteTrip(page, trip.id, trip.name);
    }
  });

  test("TC-K05 an equal split leaves nobody carrying a rounding error, and settles in one transfer", async ({
    page,
    browser,
  }) => {
    test.slow();
    test.skip(!second, "Needs E2E_VIEWER_EMAIL / E2E_VIEWER_PASSWORD.");
    const trip = await createTrip(page, "Equal split");

    try {
      const guest = await joinAs(browser, page, trip.id, "viewer");
      try {
        // 0.05 between two people cannot be halved. The odd cent goes to the
        // earliest joiner — the organizer — so the shares are 3 and 2 rather
        // than two rounded-down 2s that would lose a cent.
        await addExpense(page, trip.id, { description: "Rounding", amount: "0.05" });
        // "2 of 2" rather than the old "2 ways": the row now names the roster
        // size as well as the share count, so a split that quietly left
        // somebody out reads as "1 of 2" instead of looking correct.
        await expect(expenseCard(page, "Rounding")).toContainText("split 2 of 2");

        // Organizer paid 0.05 and owes 0.03, so is up 0.02; the guest owes
        // 0.02. Balances sum to zero, which calculateSettlements insists on.
        // Matched loosely on purpose: Intl renders USD as "US$0.02" here and
        // could reasonably render it as "$0.02" elsewhere. The sign and the
        // figure are what this row is about.
        const balances = page.locator(BALANCE_ROW);
        await expect(balances).toHaveCount(2);
        await expect(balances.filter({ hasText: /\+\D*0\.02/ })).toHaveCount(1);
        await expect(balances.filter({ hasText: /-\D*0\.02/ })).toHaveCount(1);

        // Two people settle in one transfer — at most n − 1.
        await expect(page.locator(SETTLEMENT_ROW)).toHaveCount(1);
        await expect(page.locator(SETTLEMENT_ROW)).toContainText("0.02");
      } finally {
        await guest.context.close();
      }
    } finally {
      await deleteTrip(page, trip.id, trip.name);
    }
  });

  test("TC-K06 a viewer can log an expense but cannot touch someone else's", async ({
    page,
    browser,
  }) => {
    test.slow();
    test.skip(!second, "Needs E2E_VIEWER_EMAIL / E2E_VIEWER_PASSWORD.");
    const trip = await createTrip(page, "Viewer expense");

    try {
      const guest = await joinAs(browser, page, trip.id, "viewer");
      try {
        await addExpense(page, trip.id, { description: "Organizer lunch", amount: "20.00" });

        // UC-22: logging is the one write a viewer gets. Somebody who paid for
        // lunch is owed for it whatever their role says about the itinerary.
        await addExpense(guest.page, trip.id, {
          description: "Viewer taxi",
          amount: "10.00",
        });
        await expect(guest.page.locator(EXPENSE_ROW)).toHaveCount(2);

        // UC-24: their own, yes; the organizer's, no. The control is absent
        // rather than present-and-refused.
        await expect(
          guest.page.getByRole("button", { name: "Edit Viewer taxi" }),
        ).toHaveCount(1);
        await expect(
          guest.page.getByRole("button", { name: "Edit Organizer lunch" }),
        ).toHaveCount(0);
        await expect(
          guest.page.getByRole("button", { name: "Delete Organizer lunch" }),
        ).toHaveCount(0);

        // The organizer can touch both — theirs by authorship, the viewer's by
        // being the organizer.
        await page.goto(`/trips/${trip.id}/budget`);
        await expect(
          page.getByRole("button", { name: "Edit Viewer taxi" }),
        ).toHaveCount(1);
      } finally {
        await guest.context.close();
      }
    } finally {
      await deleteTrip(page, trip.id, trip.name);
    }
  });

  test("TC-K07 one typed line becomes an expense, in the section it was typed into", async ({
    page,
  }) => {
    test.slow();
    const trip = await createTrip(page, "Quick add");

    try {
      await page.goto(`/trips/${trip.id}/budget`);

      // The preview is the safety valve for a parser that has to guess whether
      // "1.500" is grouped or decimal, so it is asserted rather than assumed:
      // the number shown before Enter is the number that gets saved.
      const box = page.getByLabel("Add an expense to Food");
      await box.fill("Dinner 45.50");
      await expect(page.getByTestId("quick-add-preview").first()).toContainText("45.50");

      await box.press("Enter");
      await expect(box).toHaveValue("");

      // Typed into Food, filed under Food — the section is the answer, so
      // nothing has to be categorised as a second step.
      await expect(section(page, "Food").locator(EXPENSE_ROW)).toHaveCount(1);
      await expect(expenseCard(page, "Dinner")).toContainText("45.50");
      await expect(page.getByTestId("budget-total")).toContainText("45.50");

      // "450k" is how the amount gets said out loud, and typing the zeros
      // instead is where a factor of ten slips in.
      await quickAdd(page, "Travel", "Grab 12k");
      await expect(expenseCard(page, "Grab")).toContainText("12,000");
    } finally {
      await deleteTrip(page, trip.id, trip.name);
    }
  });

  test("TC-K08 a line with no amount is a draft: in the total, out of the balances", async ({
    page,
  }) => {
    test.slow();
    const trip = await createTrip(page, "Draft expense");

    try {
      await page.goto(`/trips/${trip.id}/budget`);
      await quickAdd(page, "Travel", "Airport transfer");

      const card = expenseCard(page, "Airport transfer");
      await expect(card).toHaveAttribute("data-draft", "true");
      await expect(card).toContainText("Nobody assigned yet");

      // No amount and no paying side, so nothing is owed to anybody yet and the
      // nudge says so rather than leaving two numbers looking inconsistent.
      await expect(page.getByTestId("draft-nudge")).toContainText("1 expense");
      await expect(page.locator(SETTLEMENT_ROW)).toHaveCount(0);

      // The blank is a field in the row, not a link to a dialog containing one.
      await card.getByLabel("Amount for Airport transfer").fill("30.00");
      await card.getByLabel("Amount for Airport transfer").press("Enter");

      await expect(page.getByTestId("budget-total")).toContainText("30.00");
      // Still a draft: an amount alone does not say who is owed for it.
      await expect(expenseCard(page, "Airport transfer")).toHaveAttribute(
        "data-draft",
        "true",
      );

      // Assigning the paying side is what puts it in the ledger, and it splits
      // in the same gesture.
      await expenseCard(page, "Airport transfer")
        .getByTestId("paying-side")
        .selectOption({ label: "The fund" });

      await expect(expenseCard(page, "Airport transfer")).toContainText("From the fund");
      await expect(page.getByTestId("draft-nudge")).toHaveCount(0);
    } finally {
      await deleteTrip(page, trip.id, trip.name);
    }
  });

  test("TC-K09 an expense is dragged into another category and stays there", async ({
    page,
  }) => {
    test.slow();
    const trip = await createTrip(page, "Drag category");

    try {
      await page.goto(`/trips/${trip.id}/budget`);
      await quickAdd(page, "Food", "Ferry ticket 20.00");
      await expect(section(page, "Food").locator(EXPENSE_ROW)).toHaveCount(1);

      await dragCard(page, "Ferry ticket", "Travel");

      await expect(section(page, "Travel").locator(EXPENSE_ROW)).toHaveCount(1);
      await expect(section(page, "Food").locator(EXPENSE_ROW)).toHaveCount(0);

      // The optimistic paint is not the assertion. A reload is what proves the
      // server was told, rather than that the card moved on screen.
      //
      // But the two assertions above are satisfied by the paint alone, and they
      // pass the instant the drop lands — so reloading straight after them
      // navigates away mid-request and cancels the very write being checked.
      // The board flags an unconfirmed move; wait for it to clear first.
      await expect(page.getByTestId("expense-board")).not.toHaveAttribute(
        "data-saving",
        "true",
      );
      await page.reload();
      await expect(section(page, "Travel").locator(EXPENSE_ROW)).toHaveCount(1);
    } finally {
      await deleteTrip(page, trip.id, trip.name);
    }
  });

  test("TC-K10 the fund settles like a person, so leftover money comes back", async ({
    page,
  }) => {
    test.slow();
    const trip = await createTrip(page, "Common fund");

    try {
      await addToFund(page, trip.id, "100.00");
      await expect(page.getByTestId("fund-remaining")).toContainText("100.00");

      await quickAdd(page, "Stay", "Guesthouse 40.00");
      await expenseCard(page, "Guesthouse")
        .getByTestId("paying-side")
        .selectOption({ label: "The fund" });

      // 100 in, 40 out. The panel answers the question somebody asks standing
      // at a counter, which reading a settlement list backwards does not.
      await expect(page.getByTestId("fund-remaining")).toContainText("60.00");

      // And the same 60 falls out of the settlement pass without a rule about
      // refunds: the organizer put 100 in and owes 40, so the fund owes them 60.
      const settlements = page.locator(SETTLEMENT_ROW);
      await expect(settlements).toHaveCount(1);
      await expect(settlements).toContainText("The fund");
      await expect(settlements).toContainText("60.00");
    } finally {
      await deleteTrip(page, trip.id, trip.name);
    }
  });

  test("TC-K11 a budget target turns the total into a measurement", async ({ page }) => {
    test.slow();
    const trip = await createTrip(page, "Budget target");

    try {
      await page.goto(`/trips/${trip.id}/budget`);

      // No target is the normal starting state, so the meter makes no claim
      // until there is something to measure against.
      await expect(page.getByRole("progressbar", { name: "Budget used" })).toHaveCount(0);

      await page.getByRole("button", { name: "Set a budget" }).click();
      await page.getByLabel(/^Budget for the trip/).fill("500");
      await page.getByRole("button", { name: "Save" }).click();

      const meter = page.getByTestId("spend-meter");
      await expect(meter).toContainText("500.00");
      await expect(page.getByRole("progressbar", { name: "Budget used" })).toBeVisible();

      await quickAdd(page, "Stay", "Guesthouse 120.00");
      await expect(meter).toContainText("380.00");
      await expect(meter).toContainText("left");

      // Past the target it has to say so plainly. Asserting "over" rather than
      // a colour, because a red bar nobody can name is not a warning.
      await quickAdd(page, "Travel", "Flights 600.00");
      await expect(meter).toContainText("over");
      await expect(meter).toContainText("220.00");
    } finally {
      await deleteTrip(page, trip.id, trip.name);
    }
  });

  test("TC-K12 the needs-info filter shows the drafts and only the drafts", async ({
    page,
  }) => {
    test.slow();
    const trip = await createTrip(page, "Ledger filter");

    try {
      // Quick-add leaves the paying side open, so this one is a draft; the
      // dialog names a payer, so that one is not.
      await addExpense(page, trip.id, {
        description: "Museum tickets",
        amount: "30.00",
        category: "Tickets",
      });
      await quickAdd(page, "Food", "Street food 12.00");

      await expect(page.locator(EXPENSE_ROW)).toHaveCount(2);

      await page.getByTestId("filter-drafts").click();
      const rows = page.locator(EXPENSE_ROW);
      await expect(rows).toHaveCount(1);
      await expect(rows).toContainText("Street food");

      // A section with nothing left in it goes away under a filter — including
      // its quick-add box, which would otherwise be an invitation to file
      // something into a view that is deliberately partial.
      await expect(section(page, "Tickets")).toHaveCount(0);
      await expect(page.getByLabel("Add an expense to Food")).toHaveCount(0);

      // And back: every starter section returns, empty ones included.
      await page.getByTestId("filter-all").click();
      await expect(page.locator(EXPENSE_ROW)).toHaveCount(2);
      await expect(section(page, "Tickets")).toHaveCount(1);
    } finally {
      await deleteTrip(page, trip.id, trip.name);
    }
  });

  test("TC-K13 a member who is not coming is left out of the split", async ({
    page,
    browser,
  }) => {
    test.slow();
    test.skip(!second, "Needs E2E_VIEWER_EMAIL / E2E_VIEWER_PASSWORD.");

    const trip = await createTrip(page, "Not coming");

    try {
      const guest = await joinAs(browser, page, trip.id, "viewer");
      try {
        await guest.page.goto(`/trips/${trip.id}/members`);
        await guest.page.getByLabel("Your attendance").selectOption("no");
        await expect(guest.page.getByLabel("Your attendance")).toHaveValue("no");

        // Two on the roster, one of them not coming. The split is over the
        // people who are, and the row says so — "1 of 2" rather than a number
        // that looks right until somebody checks who is in it.
        await addExpense(page, trip.id, { description: "Dinner", amount: "40.00" });
        await expect(expenseCard(page, "Dinner")).toContainText("split 1 of 2");

        // The organizer paid it and is the only one sharing it, so nobody owes
        // anybody: a settlement here would be the bug this guards against.
        await expect(page.locator(SETTLEMENT_ROW)).toHaveCount(0);
      } finally {
        await guest.context.close();
      }
    } finally {
      await deleteTrip(page, trip.id, trip.name);
    }
  });

  test("TC-K14 a transfer marked as paid stops being suggested", async ({
    page,
    browser,
  }) => {
    test.slow();
    test.skip(!second, "Needs E2E_VIEWER_EMAIL / E2E_VIEWER_PASSWORD.");

    const trip = await createTrip(page, "Paid up");

    try {
      const guest = await joinAs(browser, page, trip.id, "viewer");
      try {
        // The organizer fronts 40.00 for two people, so the guest owes 20.00
        // and there is exactly one transfer to make.
        await addExpense(page, trip.id, { description: "Dinner", amount: "40.00" });
        await expect(page.locator(SETTLEMENT_ROW)).toHaveCount(1);

        await page.getByTestId("mark-paid").click();

        // Not a flag on the suggestion — the recorded transfer lands in the
        // balance map as an ordinary pair of entries, so the suggestion is
        // simply not recomputed. Nothing in lib/settlement.ts knows what "paid
        // off" means.
        await expect(page.locator(SETTLEMENT_ROW)).toHaveCount(0);
        await expect(page.locator('[data-testid="recorded-row"]')).toHaveCount(1);

        // And it survives a reload, which is what proves it reached the table
        // rather than only the screen.
        await page.reload();
        await expect(page.locator('[data-testid="recorded-row"]')).toHaveCount(1);
        await expect(page.locator(SETTLEMENT_ROW)).toHaveCount(0);

        // Everyone is square, so both balances read zero — the transfer moved
        // two numbers, not one.
        const rows = page.locator(BALANCE_ROW);
        await expect(rows).toHaveCount(2);
        await expect(rows.first()).toContainText("0.00");
      } finally {
        await guest.context.close();
      }
    } finally {
      await deleteTrip(page, trip.id, trip.name);
    }
  });

  test("TC-K15 everyone except one person still splits between the rest", async ({
    page,
    browser,
  }) => {
    test.slow();
    test.skip(!second, "Needs E2E_VIEWER_EMAIL / E2E_VIEWER_PASSWORD.");

    const trip = await createTrip(page, "Everyone except");

    try {
      const guest = await joinAs(browser, page, trip.id, "viewer");
      try {
        await page.goto(`/trips/${trip.id}/budget`);
        await openDialog(page, "Add an expense", "What for");

        const form = dialog(page);
        await form.getByLabel("What for").fill("Beers");
        await form.getByLabel(/^Amount/).fill("30.00");
        await form.getByLabel("Split").selectOption("except");

        // Leaving somebody out is one tick, not n−1 ticks. It is stored as a
        // subset — there is no fourth split_type and no migration behind this.
        // The roster is in join order, so the guest is the second box.
        await form.getByRole("checkbox").nth(1).check();
        await form.getByRole("button", { name: "Add expense" }).click();

        await expect(expenseCard(page, "Beers")).toContainText("split 1 of 2");
        // One person carrying the whole thing they also paid for means nobody
        // owes anybody.
        await expect(page.locator(SETTLEMENT_ROW)).toHaveCount(0);
      } finally {
        await guest.context.close();
      }
    } finally {
      await deleteTrip(page, trip.id, trip.name);
    }
  });

  test("TC-K16 the day strip totals each date and filters to it", async ({ page }) => {
    test.slow();
    const trip = await createTrip(page, "Day strip");

    try {
      await page.goto(`/trips/${trip.id}/budget`);

      // Two costs on the same day and one back-dated, so there are two cells
      // to compare and something to filter down to.
      await quickAdd(page, "Food", "Breakfast 10.00");
      await quickAdd(page, "Food", "Lunch 20.00");
      await addExpense(page, trip.id, {
        description: "Ferry",
        amount: "50.00",
        spentOn: "2026-09-01",
      });

      const strip = page.getByTestId("day-strip");
      await expect(strip).toBeVisible();

      const older = page.locator('[data-testid="day-cell"][data-day="2026-09-01"]');
      await expect(older).toContainText("50.00");

      await older.click();
      await expect(page.locator(EXPENSE_ROW)).toHaveCount(1);
      await expect(page.locator(EXPENSE_ROW)).toContainText("Ferry");

      // Clicking the selected day again clears it, rather than needing a
      // separate "all" control nobody would look for.
      await older.click();
      await expect(page.locator(EXPENSE_ROW)).toHaveCount(3);
    } finally {
      await deleteTrip(page, trip.id, trip.name);
    }
  });

  test("TC-K17 the deposit roster says who has not paid in yet", async ({
    page,
    browser,
  }) => {
    test.slow();
    test.skip(!second, "Needs E2E_VIEWER_EMAIL / E2E_VIEWER_PASSWORD.");

    const trip = await createTrip(page, "Deposits");

    try {
      const guest = await joinAs(browser, page, trip.id, "viewer");
      try {
        await page.goto(`/trips/${trip.id}/budget`);

        // No target is the normal state, so the panel is not there to be
        // ignored until somebody sets one.
        await expect(page.getByTestId("deposit-panel")).toHaveCount(0);

        await page.getByTestId("set-deposit").click();
        await page.getByLabel(/^Deposit per person/).fill("50");
        await page.getByRole("button", { name: "Save" }).click();

        await expect(page.getByTestId("deposit-status")).toContainText("waiting on 2");

        // One contribution clears one person, and only that person.
        await addToFund(page, trip.id, "50.00");
        await expect(page.getByTestId("deposit-status")).toContainText("waiting on 1");
        await expect(
          page.locator('[data-testid="deposit-row"][data-paid="true"]'),
        ).toHaveCount(1);
      } finally {
        await guest.context.close();
      }
    } finally {
      await deleteTrip(page, trip.id, trip.name);
    }
  });

  test("TC-K18 an estimate on a draft counts toward nothing", async ({ page }) => {
    test.slow();
    const trip = await createTrip(page, "Estimate");

    try {
      await page.goto(`/trips/${trip.id}/budget`);
      await quickAdd(page, "Stay", "Guesthouse");

      const card = expenseCard(page, "Guesthouse");
      await card.getByTestId("expense-estimate").click();
      await page.getByLabel("Estimate for Guesthouse").fill("300");
      await page.getByLabel("Estimate for Guesthouse").press("Enter");

      await expect(card.getByTestId("expense-estimate")).toContainText("300.00");

      // The whole point of the distinction: a guess is not money. It is not in
      // the total, which is the number the meter leads with, and the row is
      // still a draft.
      await expect(page.getByTestId("budget-total")).toContainText("0.00");
      await expect(card).toHaveAttribute("data-draft", "true");

      // Filling in the real amount is what moves it, and the estimate stays as
      // the record of what was guessed.
      await card.getByLabel("Amount for Guesthouse").fill("280.00");
      await card.getByLabel("Amount for Guesthouse").press("Enter");
      await expect(page.getByTestId("budget-total")).toContainText("280.00");
    } finally {
      await deleteTrip(page, trip.id, trip.name);
    }
  });

  test("TC-K19 the ledger downloads as a CSV a spreadsheet can read", async ({
    page,
  }) => {
    test.slow();
    const trip = await createTrip(page, "Export");

    try {
      await page.goto(`/trips/${trip.id}/budget`);
      await quickAdd(page, "Food", "Bun cha, two bowls 90.00");

      // Fetched through the page's own context, so this is the signed-in
      // request the anchor would make — including the membership gate, which
      // is getTripContext and not a second check that could drift from it.
      const response = await page.request.get(`/trips/${trip.id}/budget/export`);
      expect(response.status()).toBe(200);
      expect(response.headers()["content-type"]).toContain("text/csv");

      const csv = await response.text();
      // Quoted, because the description has a comma in it — the case where
      // conditional quoting gets one branch wrong.
      expect(csv).toContain('"Bun cha, two bowls"');
      expect(csv).toContain("90.00");
      // The balances table rides along under the ledger.
      expect(csv).toContain('"Net"');
    } finally {
      await deleteTrip(page, trip.id, trip.name);
    }
  });
});

/**
 * Drag a card onto a section heading.
 *
 * Hand-driven rather than `dragTo`: dnd-kit starts a drag from a PointerSensor
 * with an 8px activation distance and tracks pointermove events to decide what
 * is under the cursor, so a press-move-release with no intermediate positions
 * activates nothing and drops nowhere. The extra moves are the test.
 */
async function dragCard(page: Page, description: string, toSection: string) {
  const handle = expenseCard(page, description).getByRole("button", {
    name: /^Move .* to another category$/,
  });
  const target = section(page, toSection);

  // Scroll first, then measure. boundingBox() is in viewport coordinates and
  // page.mouse takes the same, so a target below the fold gets a y past the
  // bottom of the window — the press lands, no droppable is ever under the
  // cursor, and the drag ends exactly like a rejected one. That cost this row
  // its first two runs.
  await target.scrollIntoViewIfNeeded();
  await handle.scrollIntoViewIfNeeded();

  // hover() before measuring, because boundingBox() does not wait for anything.
  // The row this drags arrives from a server revalidation, which pushes every
  // section below it down the page — measure during that and the coordinates
  // describe a layout that no longer exists by the time the mouse gets there.
  // Passes alone, fails under load: the same shape as the hydration race in
  // openDialog, and just as easy to misread as a broken drag.
  await handle.hover();

  const from = await handle.boundingBox();
  if (!from) throw new Error("Card is not on screen");

  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  // Past the activation distance first, then onto the target in steps.
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2 + 20);

  // Proof the press became a drag, asserted while the card is still in the air.
  // A press that never activated and a drop that landed on nothing both end as
  // "the card did not move", fifteen seconds later, at whichever assertion came
  // next — this is what tells the two apart. It is also the fence below.
  await expect(page.getByTestId("drag-overlay")).toBeVisible();

  // The destination is measured *after* the drag has started, and that ordering
  // is the fix rather than a detail. dnd-kit measures every droppable once, at
  // drag start; measuring beforehand gave coordinates from before a late
  // revalidation reflowed the page, so the pointer went where the section used
  // to be and the drop landed on nothing. Passed alone, failed under load.
  const to = await target.boundingBox();
  if (!to) throw new Error("Section is not on screen");

  const viewport = page.viewportSize();
  if (viewport && (to.y < 0 || to.y + to.height > viewport.height)) {
    throw new Error("Section is not fully in the viewport — the drag cannot reach it");
  }

  await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 12 });

  // Wait for dnd-kit to admit where the pointer is, and only then let go.
  //
  // This is the whole reason this row was flaky. Collision detection runs in a
  // requestAnimationFrame, so a mouse.up() issued straight after the final
  // mouse.move() can arrive before `over` has been recomputed — the release
  // lands with no droppable under it and the drop quietly does nothing, which
  // is indistinguishable from a press that never became a drag. Nothing in the
  // app is wrong; the test was simply faster than a frame. Its own live region
  // is the honest signal that the frame has happened.
  await expect(
    page.locator("[aria-live]").filter({ hasText: `is over ${toSection}.` }),
  ).toHaveCount(1);

  await page.mouse.up();

  // A refused move puts the card back and says why (the board reverts and
  // toasts). Catching that here names the failure instead of leaving the spec
  // to time out on a card that is sitting exactly where it started.
  await expect(
    page.locator("[data-sonner-toast][data-type=error]"),
    "the board refused the move",
  ).toHaveCount(0);
}
