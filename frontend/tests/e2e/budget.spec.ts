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
import { SUPABASE_URL, accessToken, account, authHeaders } from "../support/env";
import {
  EXPENSE_ROW,
  addExpense,
  addToFund,
  categoryOf,
  chooseOption,
  createTrip,
  deleteTrip,
  dialog,
  dragExpenseToCategory,
  expenseCard,
  joinAs,
  openDialog,
  openRow,
  quickAdd,
  setAmount,
  setRate,
} from "../support/fixtures";

const BALANCE_ROW = '[data-testid="balance-row"]';
/**
 * A person's row that still asks for money, either way round.
 *
 * There is no separate suggested-transfer list since 2026-08-11: the panel is
 * one row per member settling against the pot, and `data-direction` is set only
 * where the net is non-zero. So "how many transfers are outstanding" is now
 * "how many rows carry a direction", which is what this locator counts.
 */
const OUTSTANDING_ROW = '[data-testid="balance-row"][data-direction]';

test.describe("budget", () => {
  test.use({ storageState: STORAGE_STATE.owner });
  test.skip(!account("owner"), "Needs E2E_OWNER_EMAIL / E2E_OWNER_PASSWORD.");

  const second = account("viewer");

  test("TC-K01 an expense is logged and counted in the total", async ({ page }) => {
    test.slow();
    const trip = await createTrip(page, "Budget basics");

    try {
      await page.goto(`/trips/${trip.id}/budget`);
      // The empty state is now a block rather than five labelled boxes. It had
      // to become one: the five starter sections *were* the invitation to type,
      // and cutting them left nothing on screen saying what to do. The line
      // asserted here is the invitation itself rather than the heading — a
      // heading only names the absence, and it is the sentence pointing back at
      // the quick-add box that this row exists to protect.
      await expect(page.getByTestId("expense-board")).toContainText(
        "Start in the box above",
      );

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
      await chooseOption(page, form.getByLabel("Split"), "custom");

      // Only the organizer is on this trip, so one box holds the whole bill —
      // and a short one is short by a knowable amount.
      await form.getByPlaceholder("0.00").last().fill("20.00");

      // Said while it is being typed, not only after it is refused. The server
      // check below is the one that binds; this is what stops a round trip
      // being the way anybody finds out.
      await expect(form.getByTestId("custom-remaining")).toContainText("10.00");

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
      await expect(form.getByLabel("Split")).toContainText("Custom amounts");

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

      await openRow(page, "Hotel");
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

      await openRow(page, "Beers");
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
        // "2 of 2", not "Split 2 of 2": the row says who is sharing with faces
        // under a "Shared by" label since 2026-08-11, so the word "Split" is
        // gone and the count — which is what this asserts — is on its own
        // element. Asserted there rather than on the row so it cannot pass on
        // some other "2 of 2" elsewhere in the card.
        await expect(
          expenseCard(page, "Rounding").getByTestId("expense-split"),
        ).toContainText("2 of 2");

        // Organizer paid 0.05 and owes 0.03, so is up 0.02; the guest owes
        // 0.02. Balances sum to zero, which lib/settlement.ts insists on, and
        // the 0.05/2 rounding lands on somebody rather than evaporating.
        //
        // **Everyone settles with the pot since 2026-08-11**, so both people
        // have something to do rather than one paying the other: the one who
        // fronted it gets 0.02 back out, the one who owes puts 0.02 in. The
        // figures are matched loosely because Intl renders USD as "US$0.02"
        // here and could reasonably render it as "$0.02" elsewhere.
        const balances = page.locator(BALANCE_ROW);
        await expect(balances).toHaveCount(2);

        await expect(page.locator(OUTSTANDING_ROW)).toHaveCount(2);
        await expect(
          page.locator('[data-testid="balance-row"][data-direction="owed"]'),
        ).toContainText(/Gets back\D*0\.02/);
        await expect(
          page.locator('[data-testid="balance-row"][data-direction="owes"]'),
        ).toContainText(/Needs to pay\D*0\.02/);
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
        //
        // Both rows are opened first, and it is `getByRole` that makes that
        // necessary rather than fussiness: the pencil and the bin live in the
        // row's detail since 2026-08-11, a shut detail is `display: none`, and
        // an element outside the accessibility tree is not a `button` with a
        // name — so a *present* control and an absent one both count 0. Opening
        // the row is what makes the assertion measure permission again.
        await openRow(guest.page, "Viewer taxi");
        await openRow(guest.page, "Organizer lunch");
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
        await openRow(page, "Viewer taxi");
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

  test("TC-K07 one typed line becomes an expense, filed under the category beside the box", async ({
    page,
  }) => {
    test.slow();
    const trip = await createTrip(page, "Quick add");

    try {
      await page.goto(`/trips/${trip.id}/budget`);
      await chooseOption(page, page.getByTestId("quick-add-category"), "Food");

      // The preview is the safety valve for a parser that has to guess whether
      // "1.500" is grouped or decimal, so it is asserted rather than assumed:
      // the number shown before Enter is the number that gets saved.
      const box = page.getByTestId("quick-add");
      await box.fill("Dinner 45.50");
      await expect(page.getByTestId("quick-add-preview")).toContainText("45.50");

      await box.press("Enter");
      await expect(box).toHaveValue("");

      // Picked Food, filed under Food — the picker beside the box is the
      // answer, so nothing has to be categorised as a second step.
      await expect(categoryOf(page, "Dinner")).toContainText("Food");
      // The total is read-only text again since 2026-08-11 — it is what the
      // line comes to, not a field — so this reads its content rather than a
      // value. The price cell beside it is the input.
      await expect(
        expenseCard(page, "Dinner").getByTestId("expense-amount"),
      ).toContainText("45.50");
      await expect(page.getByTestId("budget-total")).toContainText("45.50");

      // "450k" is how the amount gets said out loud, and typing the zeros
      // instead is where a factor of ten slips in.
      await quickAdd(page, "Travel", "Grab 12k");
      await expect(
        expenseCard(page, "Grab").getByTestId("expense-amount"),
      ).toContainText("12,000");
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
      // **What makes this a draft is the missing amount, and only that
      // (2026-08-12).** Quick-add used to leave the paying side blank as well,
      // so this row had two blanks; it now defaults to the pot, which is the
      // arrangement the rest of the screen already assumes. The picker is
      // asserted rather than the row's prose because the meta line used to open
      // with "Nobody assigned yet" while the picker beside it said the same
      // thing — one fact, printed twice.
      await expect(card.getByTestId("paying-side")).toContainText("The pot");

      // No amount, so there is no share to owe anybody and the nudge says so
      // rather than leaving two numbers looking inconsistent.
      await expect(page.getByTestId("draft-nudge")).toContainText("1 expense");
      await expect(page.locator(OUTSTANDING_ROW)).toHaveCount(0);

      // The blank is a field in the row, not a link to a dialog containing one.
      await card.getByLabel("Unit price for Airport transfer").fill("30.00");
      await card.getByLabel("Unit price for Airport transfer").press("Enter");

      await expect(page.getByTestId("budget-total")).toContainText("30.00");
      // And with the pot already on the paying side, the amount is the last
      // blank: the row joins the ledger, splits in the same gesture, and the
      // roster owes the pot for it.
      await expect(expenseCard(page, "Airport transfer")).not.toHaveAttribute(
        "data-draft",
        "true",
      );
      await expect(page.getByTestId("draft-nudge")).toHaveCount(0);

      const owing = page.locator(OUTSTANDING_ROW);
      await expect(owing).toHaveCount(1);
      await expect(owing).toHaveAttribute("data-direction", "owes");

      // The picker is still what moves a row in and out of the ledger, in both
      // directions: take the paying side away and the balances let go of it.
      //
      // Behind the disclosure, because an *answered* paying side lives in the
      // row's detail — only the unanswered one is kept on the front line, where
      // the board is scanned for it.
      await openRow(page, "Airport transfer");
      await chooseOption(
        page,
        expenseCard(page, "Airport transfer").getByTestId("paying-side"),
        { label: "Who paid?" },
      );

      await expect(expenseCard(page, "Airport transfer")).toHaveAttribute(
        "data-draft",
        "true",
      );
      await expect(page.getByTestId("draft-nudge")).toContainText("1 expense");
      await expect(page.locator(OUTSTANDING_ROW)).toHaveCount(0);
    } finally {
      await deleteTrip(page, trip.id, trip.name);
    }
  });

  test("TC-K09 an expense is filed under another category and stays there", async ({
    page,
  }) => {
    test.slow();
    const trip = await createTrip(page, "Refile category");

    try {
      await page.goto(`/trips/${trip.id}/budget`);
      await quickAdd(page, "Food", "Ferry ticket 20.00");
      await expect(categoryOf(page, "Ferry ticket")).toContainText("Food");

      // The picker, not the drag. Both write the same thing through the same
      // handler; TC-K26 is the one that exercises the drag.
      await openRow(page, "Ferry ticket");
      await chooseOption(page, categoryOf(page, "Ferry ticket"), "Travel");
      await expect(categoryOf(page, "Ferry ticket")).toContainText("Travel");

      // The optimistic paint is not the assertion. A reload is what proves the
      // server was told, rather than that the picker moved on screen.
      //
      // But the assertion above is satisfied by the paint alone, and it passes
      // the instant the select changes — so reloading straight after it
      // navigates away mid-request and cancels the very write being checked.
      // The board flags an unconfirmed move; wait for it to clear first.
      await expect(page.getByTestId("expense-board")).not.toHaveAttribute(
        "data-saving",
        "true",
      );
      await page.reload();
      await expect(categoryOf(page, "Ferry ticket")).toContainText("Travel");

      // And the row is in the Travel band, which is the stronger claim: the
      // picker showing "Travel" is a control's value, being inside that section
      // is where the board has actually filed it. `data-category` is the folded
      // key, so it is lowercase.
      await expect(
        page
          .locator('[data-testid="category-group"][data-category="travel"]')
          .locator(EXPENSE_ROW),
      ).toContainText("Ferry ticket");
      await expect(
        page
          .locator('[data-testid="category-group"][data-category="food"]')
          .locator(EXPENSE_ROW),
      ).toHaveCount(0);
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

      // No dropdown here any more: quick-add files a cost against the pot by
      // default (2026-08-12), which is the arrangement this whole spec is
      // about. The picker is exercised from both directions in TC-K08.
      await quickAdd(page, "Stay", "Guesthouse 40.00");
      await expect(
        expenseCard(page, "Guesthouse").getByTestId("paying-side"),
      ).toContainText("The pot");

      // 100 in, 40 out. The panel answers the question somebody asks standing
      // at a counter, which reading a settlement list backwards does not.
      await expect(page.getByTestId("fund-remaining")).toContainText("60.00");

      // And the same 60 falls out of the balances without a rule about refunds:
      // the organizer put 100 in and owes 40, so the pot owes them 60 back.
      // **This is the end-of-trip refund**, and there is no code anywhere that
      // knows the word — it is one person's net, settled against the pot like
      // every other row.
      const outstanding = page.locator(OUTSTANDING_ROW);
      await expect(outstanding).toHaveCount(1);
      await expect(outstanding).toHaveAttribute("data-direction", "owed");
      await expect(outstanding).toContainText("60.00");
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
      // **A draft is a row with no amount now (2026-08-12).** Quick-add used to
      // leave the paying side open as well, so any quick-added line was a
      // draft; it defaults to the pot, so the only blank it can still leave is
      // the number. That is what "needs info" means on this board.
      await addExpense(page, trip.id, {
        description: "Museum tickets",
        amount: "30.00",
        category: "Tickets",
      });
      await quickAdd(page, "Food", "Street food");

      await expect(page.locator(EXPENSE_ROW)).toHaveCount(2);

      const chip = page.getByTestId("filter-drafts");
      await expect(chip).toContainText("1");

      await chip.click();
      const rows = page.locator(EXPENSE_ROW);
      await expect(rows).toHaveCount(1);
      await expect(rows).toContainText("Street food");

      // **One chip, and pressing it again is how the view is cleared
      // (2026-08-13).** There were three pills and a "Show everything" button;
      // "All" only ever undid the other two and "Mine" answered a question the
      // card itself answers once it is opened. A toggle needs neither.
      //
      // There is no category filter to compose with either. Every category is a
      // band and all of them are on screen, so filtering to one would hide the
      // comparison the board exists to make — the same argument that retired the
      // day strip, applied to the axis that replaced it.
      await chip.click();
      await expect(page.locator(EXPENSE_ROW)).toHaveCount(2);

      // And the whole row goes once nothing needs an amount: a control that is
      // usually a no-op is chrome, one that appears when it has something to do
      // is a prompt. Pricing the draft is also what proves the filter cannot
      // strand the board — the chip carrying the way back would be unmounted.
      await setAmount(page, "Street food", "12.00");
      await expect(chip).toHaveCount(0);
      await expect(page.locator(EXPENSE_ROW)).toHaveCount(2);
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
        await chooseOption(guest.page, guest.page.getByLabel("Your attendance"), "no");
        await expect(guest.page.getByLabel("Your attendance")).toContainText("Not going");

        // Two on the roster, one of them not coming. The split is over the
        // people who are, and the row says so — "1 of 2" rather than a number
        // that looks right until somebody checks who is in it.
        await addExpense(page, trip.id, { description: "Dinner", amount: "40.00" });
        await expect(
          expenseCard(page, "Dinner").getByTestId("expense-split"),
        ).toContainText("1 of 2");

        // The organizer paid it and is the only one sharing it, so nobody owes
        // anybody: a settlement here would be the bug this guards against.
        await expect(page.locator(OUTSTANDING_ROW)).toHaveCount(0);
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
        // The organizer fronts 40.00 for two people. **Both of them now have
        // something to do**, because everybody settles with the pot rather than
        // with each other: the guest owes 20.00 in, and the organizer is 20.00
        // out of pocket and gets it back out.
        await addExpense(page, trip.id, { description: "Dinner", amount: "40.00" });
        await expect(page.locator(OUTSTANDING_ROW)).toHaveCount(2);

        const owes = page.locator(
          '[data-testid="balance-row"][data-direction="owes"]',
        );
        await owes.getByTestId("mark-paid").click();

        // Not a flag on a suggestion — the recorded transfer lands in the
        // balance map as an ordinary pair of entries, so the row goes quiet
        // because its net moved. Nothing in lib/settlement.ts knows what "paid
        // off" means. The pot is now holding the 20.00, so the person who
        // fronted it is still owed and is the one row left.
        await expect(page.locator(OUTSTANDING_ROW)).toHaveCount(1);
        await expect(page.locator(OUTSTANDING_ROW)).toHaveAttribute(
          "data-direction",
          "owed",
        );

        // It survives a reload, which is what proves it reached the table
        // rather than only the screen. The history folded into the person it is
        // about, so it is inside that row's own detail rather than a third
        // list — which is why the row has to be opened to see it.
        await page.reload();
        await page
          .locator('[data-testid="balance-row"][data-settled="true"]')
          .getByTestId("balance-detail-toggle")
          .click();
        await expect(page.locator('[data-testid="recorded-row"]')).toHaveCount(1);

        // Paying the last one out empties the pot and squares everybody.
        await page.locator(OUTSTANDING_ROW).getByTestId("mark-paid").click();
        await expect(page.locator(OUTSTANDING_ROW)).toHaveCount(0);

        const rows = page.locator(BALANCE_ROW);
        await expect(rows).toHaveCount(2);
        await expect(rows.first()).toContainText("All square");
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
        await chooseOption(page, form.getByLabel("Split"), "subset");

        // Leaving somebody out is one untick, not n−1 ticks. There used to be a
        // fourth option on the Split control called "Everyone except…" that
        // inverted its own checklist to get here; the list simply arrives
        // ticked now, which is the same gesture with one less thing to read.
        // The roster is in join order, so the guest is the second box.
        const boxes = form.getByRole("checkbox");
        await expect(boxes).toHaveCount(2);
        await expect(boxes.nth(0)).toBeChecked();
        await expect(boxes.nth(1)).toBeChecked();

        await boxes.nth(1).uncheck();
        await form.getByRole("button", { name: "Add expense" }).click();

        await expect(
          expenseCard(page, "Beers").getByTestId("expense-split"),
        ).toContainText("1 of 2");
        // One person carrying the whole thing they also paid for means nobody
        // owes anybody.
        await expect(page.locator(OUTSTANDING_ROW)).toHaveCount(0);
      } finally {
        await guest.context.close();
      }
    } finally {
      await deleteTrip(page, trip.id, trip.name);
    }
  });

  test("TC-K16 every category is a band, and each one totals itself", async ({
    page,
  }) => {
    test.slow();
    const trip = await createTrip(page, "Category bands");

    try {
      await page.goto(`/trips/${trip.id}/budget`);

      await quickAdd(page, "Food", "Breakfast 10.00");
      await quickAdd(page, "Food", "Lunch 20.00");

      // Each band carries its own total. This is the board's version of a
      // ledger footing — the bands add up and the bar above sums the bands.
      // `data-category` is the folded key, so it is lowercase whatever casing
      // the heading prints.
      await expect(
        page.locator('[data-testid="category-heading"][data-category="food"]'),
      ).toContainText("30.00");

      // **The empty band is the whole point.** A grouped list only shows a
      // category once something is filed under it, so there was nowhere to drop
      // the first cost of a kind. Every starter category gets a band whether or
      // not it holds anything.
      const empty = page.locator(
        '[data-testid="category-group"][data-category="stay"]',
      );
      await expect(empty).toBeVisible();
      await expect(empty).toContainText("Drop a cost here");
      await expect(
        page.locator('[data-testid="category-heading"][data-category="stay"]'),
      ).toContainText("0.00");

      // **The unfiled pile is the one band that comes and goes**, and since
      // 2026-08-11 it also leads rather than trails. With nothing in it there
      // is no band: it is not a kind of cost, it is the absence of one, and
      // nothing is ever dropped *into* it — so an empty one would be a
      // permanent "Drop a cost here" above Food on every trip that had
      // bothered to file anything.
      await expect(
        page.locator('[data-testid="category-group"][data-category="uncategorised"]'),
      ).toHaveCount(0);

      // Give it a row and it is a real band with a real total, sitting first,
      // which is where a cost you have not filed yet belongs: directly under
      // the box that made it, a short drag *down* from being sorted out.
      await quickAdd(page, "Uncategorised", "Souvenirs 5.00");
      const unfiled = page.locator(
        '[data-testid="category-group"][data-category="uncategorised"]',
      );
      await expect(unfiled).toBeVisible();
      await expect(
        page.locator('[data-testid="category-heading"][data-category="uncategorised"]'),
      ).toContainText("5.00");
      // First on the board, ahead of the starter set.
      await expect(
        page.locator('[data-testid="category-group"]').first(),
      ).toHaveAttribute("data-category", "uncategorised");
    } finally {
      await deleteTrip(page, trip.id, trip.name);
    }
  });

  test("TC-K26 dragging a cost to another category files it and both totals follow", async ({
    page,
  }) => {
    test.slow();
    const trip = await createTrip(page, "Drag category");

    try {
      await addExpense(page, trip.id, {
        description: "Ferry",
        amount: "50.00",
        category: "Food",
      });

      const food = page.locator(
        '[data-testid="category-heading"][data-category="food"]',
      );
      const travel = page.locator(
        '[data-testid="category-heading"][data-category="travel"]',
      );
      await expect(food).toContainText("50.00");
      await expect(travel).toContainText("0.00");

      await dragExpenseToCategory(page, "Ferry", "travel");

      // The card is in the other band and both headings have moved with it.
      await expect(
        page
          .locator('[data-testid="category-group"][data-category="travel"]')
          .locator(EXPENSE_ROW),
      ).toContainText("Ferry");
      await expect(travel).toContainText("50.00");
      await expect(food).toContainText("0.00");

      // The board paints the move before the server has confirmed it, so the
      // reload has to wait for the write or it cancels the request it is
      // checking (REG-16).
      await expect(page.getByTestId("expense-board")).not.toHaveAttribute(
        "data-saving",
        "true",
      );
      await page.reload();
      await expect(
        page
          .locator('[data-testid="category-group"][data-category="travel"]')
          .locator(EXPENSE_ROW),
      ).toContainText("Ferry");
    } finally {
      await deleteTrip(page, trip.id, trip.name);
    }
  });

  test("TC-K27 a total that is already there can be corrected in the row", async ({
    page,
  }) => {
    test.slow();
    const trip = await createTrip(page, "Amount cell");

    try {
      // Priced through the dialog, so the row arrives with a real amount and a
      // real split — the state where the old row offered no way in at all.
      await addExpense(page, trip.id, {
        description: "Guesthouse",
        amount: "80.00",
      });
      await expect(page.getByTestId("budget-total")).toContainText("80.00");

      // **The number most likely to be wrong used to be the only one that was
      // not editable.** An amount that existed was plain text, and correcting a
      // typo meant opening the dialog; the blank field only ever appeared on a
      // row that had never been priced.
      await setAmount(page, "Guesthouse", "95.00");

      const row = expenseCard(page, "Guesthouse");
      await expect(page.getByTestId("budget-total")).toContainText("95.00");
      // And it re-split in the same breath, or the ledger and the settlement
      // list would be describing different money.
      await expect(row.getByTestId("expense-split")).toContainText("1 of 1");
      await expect(row.getByTestId("expense-amount")).toContainText("95.00");

      await page.reload();
      await expect(page.getByTestId("budget-total")).toContainText("95.00");
    } finally {
      await deleteTrip(page, trip.id, trip.name);
    }
  });

  test("TC-K23 a unit price and a quantity price an unpriced row", async ({
    page,
  }) => {
    test.slow();
    const trip = await createTrip(page, "Line items");

    try {
      await page.goto(`/trips/${trip.id}/budget`);
      // No amount yet — the state the rate cells are most often used from.
      await quickAdd(page, "Stay", "Homestay");

      await setRate(page, "Homestay", "12.50", "4");

      const row = expenseCard(page, "Homestay");
      // Both numbers read back as typed, and the third is their product.
      await expect(row.getByTestId("rate-quantity")).toHaveValue("4");
      await expect(row.getByTestId("expense-amount")).toContainText("50.00");

      // **The product is money, and this is the half of the rule that changed
      // on 2026-08-10.** It used to land in `estimated_cents` because the row
      // had no amount — the same two boxes doing two different things depending
      // on a state nobody could see. TC-K24 is the other half and now agrees
      // with this one rather than contrasting with it.
      await expect(page.getByTestId("budget-total")).toContainText("50.00");

      // And pricing it is what finishes it. Until 2026-08-12 this row stayed a
      // draft — an amount alone said nothing about who was owed — but the pot
      // is on the paying side from the moment the line is typed, so the rate
      // cells fill the last blank and the split happens in the same gesture.
      await expect(row).not.toHaveAttribute("data-draft", "true");
      await expect(page.getByTestId("draft-nudge")).toHaveCount(0);
    } finally {
      await deleteTrip(page, trip.id, trip.name);
    }
  });

  test("TC-K24 a rate on a priced row multiplies the amount", async ({ page }) => {
    test.slow();
    const trip = await createTrip(page, "Line items priced");

    try {
      // Priced and paid for, so it is in the ledger before the rate is touched.
      await addExpense(page, trip.id, {
        description: "Bike hire",
        amount: "20.00",
      });
      await expect(page.getByTestId("budget-total")).toContainText("20.00");

      await setRate(page, "Bike hire", "20.00", "3");

      // The product replaces the amount and re-splits. Same destination as
      // TC-K23 now: a rate is money wherever it is typed.
      const row = expenseCard(page, "Bike hire");
      await expect(row.getByTestId("expense-amount")).toContainText("60.00");
      await expect(page.getByTestId("budget-total")).toContainText("60.00");

      // Quantity is units bought, never the number of people sharing. One
      // person on this trip, three bikes, one share.
      await expect(row.getByTestId("expense-split")).toContainText("1 of 1");
    } finally {
      await deleteTrip(page, trip.id, trip.name);
    }
  });

  test("TC-K25 a note is saved beside a row", async ({ page }) => {
    test.slow();
    const trip = await createTrip(page, "Row notes");

    try {
      await page.goto(`/trips/${trip.id}/budget`);
      // "Travel", not "Transport": the picker offers the five starter
      // categories plus whatever this trip has already used, and a name that is
      // neither is not in the list to be chosen.
      await quickAdd(page, "Travel", "Coach tickets 40.00");

      const row = expenseCard(page, "Coach tickets");
      await openRow(page, "Coach tickets");
      await row.getByTestId("expense-note").click();
      await row.getByLabel("Note for Coach tickets").fill("Dự kiến");
      await row.getByLabel("Note for Coach tickets").press("Enter");

      await expect(row.getByTestId("expense-note")).toContainText("Dự kiến");

      // It survives a reload, which is the only thing separating a saved note
      // from a painted one.
      await page.reload();
      await expect(
        expenseCard(page, "Coach tickets").getByTestId("expense-note"),
      ).toContainText("Dự kiến");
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

  test("TC-K28 a pot total is split equally into a deposit per person", async ({
    page,
    browser,
  }) => {
    test.slow();
    test.skip(!second, "Needs E2E_VIEWER_EMAIL / E2E_VIEWER_PASSWORD.");

    const trip = await createTrip(page, "Split the pot");

    try {
      const guest = await joinAs(browser, page, trip.id, "viewer");
      try {
        await page.goto(`/trips/${trip.id}/budget`);
        await page.getByTestId("set-deposit").click();

        // Per person is the default mode, and the box says so — the roster
        // stores a per-head figure whichever way it was arrived at.
        await expect(page.getByLabel(/^Deposit per person/)).toBeVisible();

        await page.getByRole("button", { name: "Total" }).click();
        await page.getByLabel(/^Total in the pot/).fill("100");

        // The division is shown before it is saved, because the each is what
        // gets stored and it is rounded up — 100 between 2 is exact here, and
        // the preview is what makes the rounded case honest.
        const split = page.getByTestId("deposit-split");
        await expect(split).toContainText("2 people");
        await expect(split).toContainText("50.00");

        await page.getByRole("button", { name: "Save" }).click();

        // Stored per head: the roster asks each person for their half, not for
        // the whole pot.
        await expect(page.getByTestId("deposit-panel")).toContainText("50.00");
        await expect(page.getByTestId("deposit-status")).toContainText("waiting on 2");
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
      await openRow(page, "Guesthouse");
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
      await card.getByLabel("Unit price for Guesthouse").fill("280.00");
      await card.getByLabel("Unit price for Guesthouse").press("Enter");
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

  test("TC-K20 the breakdown groups spending by category and folds case", async ({
    page,
  }) => {
    test.slow();
    const trip = await createTrip(page, "Category breakdown");

    try {
      await page.goto(`/trips/${trip.id}/budget`);

      // One category is not a breakdown, it is the total again with a label on
      // it — so nothing is drawn until there are two things to compare.
      await quickAdd(page, "Food", "Dinner 30.00");
      await expect(page.getByTestId("category-split")).toHaveCount(0);

      await quickAdd(page, "Travel", "Taxi 10.00");

      const legend = page.getByTestId("category-legend-row");
      await expect(legend).toHaveCount(2);
      // Dearest first, and the percentages are of what has been logged rather
      // than of the budget — this is a comparison between categories.
      await expect(legend.nth(0)).toContainText("Food");
      await expect(legend.nth(0)).toContainText("30.00");
      await expect(legend.nth(0)).toContainText("75%");
      await expect(legend.nth(1)).toContainText("Travel");
      await expect(legend.nth(1)).toContainText("25%");

      // The trap this rules out: `expenses.category` is free text, so "Diving"
      // and "diving" are two different strings in the column. They have to be
      // one segment, or the breakdown quietly disagrees with the picker and the
      // filter — both of which compare through `categoryKey`. Inventing the
      // same name twice in two casings is the only route that can store both.
      await invent(page, "Diving", "Wetsuit 20.00");
      await invent(page, "diving", "Boat trip 20.00");

      await expect(legend).toHaveCount(3);
      await expect(legend.filter({ hasText: /diving/i })).toHaveCount(1);
      await expect(legend.filter({ hasText: /diving/i })).toContainText("40.00");
    } finally {
      await deleteTrip(page, trip.id, trip.name);
    }
  });

  test("TC-K21 the plan says roughly what each person is in for", async ({
    page,
    browser,
  }) => {
    test.slow();
    test.skip(!second, "Needs E2E_VIEWER_EMAIL / E2E_VIEWER_PASSWORD.");

    const trip = await createTrip(page, "Plan per head");

    try {
      await page.goto(`/trips/${trip.id}/budget`);

      // **A second member is the point, not scaffolding.** This ran on a solo
      // trip until 2026-08-13, where the forecast divides by one and therefore
      // prints the trip total a second time under a different label. The line
      // is not drawn at all below two people now — "how much should everyone
      // bring" is a group's question — so a solo fixture would be asserting
      // that an absent element contains a number.
      const guest = await joinAs(browser, page, trip.id, "viewer");
      try {
        await page.goto(`/trips/${trip.id}/budget`);

        // Nothing logged, nothing planned and no budget: there is nothing to
        // divide, and a line saying "≈ 0.00 each" would be a claim about a trip
        // nobody has costed yet.
        await expect(page.getByTestId("per-head-estimate")).toHaveCount(0);

        await quickAdd(page, "Food", "Dinner 40.00");
        const perHead = page.getByTestId("per-head-estimate");
        await expect(perHead).toContainText("20.00");
        await expect(perHead).toContainText("2 people");

        // An estimate on an unpriced draft is money nobody has spent, so it
        // stays out of the total and the balances — and it belongs in this
        // forecast, which is the one number on the page that is explicitly
        // about what has *not* happened yet.
        await quickAdd(page, "Travel", "Boat charter");
        const draft = expenseCard(page, "Boat charter");
        await openRow(page, "Boat charter");
        await draft.getByTestId("expense-estimate").click();
        await draft.getByLabel("Estimate for Boat charter").fill("60.00");
        await draft.getByLabel("Estimate for Boat charter").press("Enter");

        await expect(perHead).toContainText("50.00");
        // And the estimate has still not become money.
        await expect(page.getByTestId("budget-total")).toContainText("40.00");

        // With a target set, the forecast divides the target instead. That is
        // the number the group is actually asked to bring, and it says which it
        // is — the stat this replaces was removed for reading as somebody's
        // share.
        await page.getByRole("button", { name: "Set a budget" }).click();
        await page.getByLabel(/^Budget for the trip/).fill("500");
        await page.getByRole("button", { name: "Save" }).click();

        await expect(perHead).toContainText("250.00");
        await expect(perHead).toContainText("the budget over 2 people");
      } finally {
        await guest.context.close();
      }
    } finally {
      await deleteTrip(page, trip.id, trip.name);
    }
  });

  test("TC-K22 closing the book stops every write, and reopening lets them back", async ({
    page,
    request,
  }) => {
    test.slow();
    // Past, because that is the only time the control is offered: a "close the
    // book" button on a trip that is still running is a button that is usually
    // wrong to press, and those get ignored.
    const trip = await createTrip(page, "Closing time", {
      start: "2026-07-01",
      end: "2026-07-02",
    });

    try {
      // Solo, so the payer is the only member and their share is the whole
      // bill — balances at zero, settlement list empty, nothing left to
      // transfer. The other half of when the control appears. The payer is left
      // to default rather than named: the select shows real display names, not
      // "You", so naming it here would couple this row to a seeded profile.
      await addExpense(page, trip.id, {
        description: "Guesthouse",
        amount: "80.00",
      });
      await expect(page.locator(OUTSTANDING_ROW)).toHaveCount(0);

      await page.getByTestId("close-book").click();
      await page.getByRole("button", { name: "Close it" }).click();

      await expect(page.getByTestId("budget-closed")).toBeVisible();
      // The ledger stays readable; everything that writes to it has gone.
      await expect(page.locator(EXPENSE_ROW)).toHaveCount(1);
      await expect(page.getByTestId("quick-add")).toBeHidden();
      await expect(page.getByTestId("close-book")).toHaveCount(0);

      // The lock is not the hidden controls. A member can reach PostgREST
      // directly (TC-E17), so the same refusal has to hold for a write that
      // never touches this page — which is what the trigger in
      // 20260807090000_trip_budget_closed.sql is for.
      const token = await accessToken("owner");
      expect(token, "the owner's token, for the direct write").not.toBeNull();
      const refused = await request.fetch(`${SUPABASE_URL}/rest/v1/expenses`, {
        method: "POST",
        headers: authHeaders(token!),
        data: {
          trip_id: trip.id,
          description: "Straight to PostgREST",
          amount_cents: 500,
          currency: "USD",
          split_type: "equal",
        },
      });
      expect(refused.ok()).toBe(false);
      expect(await refused.text()).toContain("closed");

      await page.getByTestId("reopen-book").click();
      await expect(page.getByTestId("budget-closed")).toHaveCount(0);
      await expect(page.getByTestId("quick-add")).toBeVisible();
    } finally {
      await deleteTrip(page, trip.id, trip.name);
    }
  });
});

/**
 * Type a brand-new category name, then log a line under it.
 *
 * The picker only offers what already exists, so this is the one route that can
 * put a name into `expenses.category` that nothing has snapped to a starter —
 * and therefore the only way to store the same category in two different
 * casings, which is what TC-K20 is about.
 */
async function invent(page: Page, name: string, line: string): Promise<void> {
  await chooseOption(page, page.getByTestId("quick-add-category"), "__new__");
  const field = page.getByLabel("New category name");
  await field.fill(name);
  await field.press("Enter");

  const box = page.getByTestId("quick-add");
  await box.fill(line);
  await box.press("Enter");
  await expect(box).toHaveValue("");
}

/*
 * The board's drag helper lives in tests/support/fixtures.ts as
 * `dragExpenseToCategory`, not here — the timeline needs the same care and a
 * shared helper is the only place that note stays read.
 *
 * Two specs cover the same write from opposite ends on purpose: TC-K09 files an
 * expense through the picker on its row, TC-K26 drags the card. They go through
 * one handler on the board, so a regression in the optimistic paint or the
 * `data-saving` flag shows up in both, and a regression in either control shows
 * up in one.
 */
