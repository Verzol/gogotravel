/**
 * Suite C — timeline (docs/05-Test-Plan.md §5).
 *
 * Most rows here still need an activity fixture or a second role. TC-C12 and
 * TC-C13 no longer do: build step 6 landed the drag client, so they build their
 * own trip, drag, and clean up after themselves.
 */
import { test, expect, type Locator, type Page } from "@playwright/test";

import { STORAGE_STATE } from "../../playwright.config";
import { account } from "../support/env";
import {
  TICKET,
  addActivity,
  addIdea,
  addTimedActivity,
  chooseOption,
  createTrip,
  deleteTrip,
  joinAs,
  pool,
  rail,
} from "../support/fixtures";

test.describe("timeline", () => {
  test.use({ storageState: STORAGE_STATE.owner });
  test.skip(!account("owner"), "Needs E2E_OWNER_EMAIL / E2E_OWNER_PASSWORD.");

  test.fixme("TC-C01 one rail per day, ascending, labelled", async () => {});
  test.fixme("TC-C02 a trip with null dates shows a role-aware empty state", async () => {});
  test.fixme("TC-C03 timed activities sort before untimed ones", async () => {});
  test("TC-C04 viewers see a read-only timeline", async ({ page, browser }) => {
    // Builds a real trip through the UI and tears it down again, which is a
    // dozen server round trips. Under full parallelism that outgrows the
    // default 30s; test.slow() triples it rather than making the suite serial.
    test.slow();
    test.skip(!account("viewer"), "Needs E2E_VIEWER_* — the second account the role specs join as.");
    const trip = await createTrip(page, "Viewer read-only");
    let joined: Awaited<ReturnType<typeof joinAs>> | null = null;

    try {
      await addActivity(page, 0, "Sunset cruise");
      joined = await joinAs(browser, page, trip.id, "viewer");
      const viewer = joined.page;

      await viewer.goto(`/trips/${trip.id}/timeline`);
      // The card is there — this is read-only, not invisible.
      await expect(viewer.getByText("Sunset cruise")).toBeVisible();
      await expect(viewer.getByText(/you.re a viewer/i)).toBeVisible();

      // Every way to change the day is gone: add, the per-card controls, the
      // grip. These names track the aria-labels in activity-quick-actions.tsx
      // and activity-time-chip.tsx — a renamed control must fail here rather
      // than quietly matching nothing and passing.
      await expect(viewer.getByRole("button", { name: /Add (the first thing|to this day|idea)/ })).toHaveCount(0);
      await expect(viewer.getByRole("button", { name: /^(Mark|Remove|Edit) / })).toHaveCount(0);
      await expect(viewer.getByRole("button", { name: /a time for/ })).toHaveCount(0);
      await expect(viewer.getByRole("button", { name: /Reorder|Move to another day/ })).toHaveCount(0);

      // And the pages a viewer has no business on stay hidden, not merely
      // unlinked — Settings is notFound() rather than a redirect (PRD §7).
      await expect(viewer.getByRole("link", { name: "Settings" })).toHaveCount(0);
      await viewer.goto(`/trips/${trip.id}/settings`);
      // The copy in app/trips/[tripId]/not-found.tsx. Deliberately the same
      // page a non-member sees, so a refusal never confirms the trip exists.
      await expect(viewer.getByText(/isn.t available/i)).toBeVisible();
    } finally {
      await joined?.context.close();
      await deleteTrip(page, trip.id, trip.name);
    }
  });
  test.fixme("TC-C05 add an activity with a title only", async () => {});

  test("TC-C06 add an activity with time, category and notes", async ({ page }) => {
    test.slow();
    const trip = await createTrip(page, "Full activity");
    const day = rail(page, 0);

    try {
      await day.getByRole("button", { name: /Add (the first thing|to this day)/ }).click();
      await page.getByLabel("Title").fill("Đại Nội");
      await page.getByLabel("Starts").fill("09:00");
      await page.getByLabel("Ends").fill("11:30");
      await chooseOption(page, page.getByLabel("Category"), "sightseeing");
      await page.getByLabel("Notes").fill("Buy tickets at the south gate.");
      await page.getByRole("button", { name: "Add activity" }).click();

      const card = page.locator(TICKET, { hasText: "Đại Nội" });
      await expect(card.getByText("09:00 – 11:30")).toBeVisible();
      await expect(card.getByText("Sightseeing")).toBeVisible();
      await expect(card.getByText(/south gate/)).toBeVisible();

      await page.reload();
      await expect(
        page.locator(TICKET, { hasText: "Đại Nội" }).getByText("09:00 – 11:30"),
      ).toBeVisible();
    } finally {
      await deleteTrip(page, trip.id, trip.name);
    }
  });

  test.fixme("TC-C07 an empty activity title is refused", async () => {});
  // TC-C08 stays blocked deliberately: both time fields are <input type="time">,
  // so the browser will not surrender an out-of-range value for the action to
  // refuse. The HH:MM rule is still asserted server-side — see the timeField
  // schema in app/actions/activities.ts.
  test.fixme("TC-C08 an invalid time is refused", async () => {});

  test("TC-C09 a status change persists", async ({ page }) => {
    test.slow();
    const trip = await createTrip(page, "Status change");

    try {
      await addActivity(page, 0, "Sunset cruise");
      const card = page.locator(TICKET, { hasText: "Sunset cruise" });
      await expect(card.getByText("Idea")).toBeVisible();

      await card.getByRole("button", { name: /^Mark .* as Confirmed$/ }).click();
      await expect(card.getByText("Confirmed")).toBeVisible();

      await page.reload();
      await expect(
        page.locator(TICKET, { hasText: "Sunset cruise" }).getByText("Confirmed"),
      ).toBeVisible();
    } finally {
      await deleteTrip(page, trip.id, trip.name);
    }
  });

  test("TC-C10 editing an activity persists", async ({ page }) => {
    test.slow();
    const trip = await createTrip(page, "Edit activity");

    try {
      await addActivity(page, 0, "Night market");
      const card = page.locator(TICKET, { hasText: "Night market" });

      await card.getByRole("button", { name: /^Edit / }).click();
      await page.getByLabel("Title").fill("Đông Ba market");
      await page.getByLabel("Starts").fill("18:00");
      await chooseOption(page, page.getByLabel("Category"), "food");
      await page.getByRole("button", { name: "Save changes" }).click();

      const edited = page.locator(TICKET, { hasText: "Đông Ba market" });
      await expect(edited.getByText("18:00")).toBeVisible();
      await expect(edited.getByText("Food")).toBeVisible();

      await page.reload();
      const reloaded = page.locator(TICKET, { hasText: "Đông Ba market" });
      await expect(reloaded).toBeVisible();
      await expect(reloaded.getByText("18:00")).toBeVisible();
      await expect(page.getByText("Night market")).toHaveCount(0);
    } finally {
      await deleteTrip(page, trip.id, trip.name);
    }
  });

  test.fixme("TC-C11 deleting an activity removes it for everyone", async () => {});
  test("TC-C12 reorder activities within a day by drag", async ({ page }) => {
    // Builds a real trip through the UI and tears it down again, which is a
    // dozen server round trips. Under full parallelism that outgrows the
    // default 30s; test.slow() triples it rather than making the suite serial.
    test.slow();
    const trip = await createTrip(page, "Drag reorder");

    try {
      await addActivity(page, 0, "Snorkelling");
      await addActivity(page, 0, "Night market");

      const day = rail(page, 0);
      await expect(day.locator(TICKET)).toHaveText([/Snorkelling/, /Night market/]);

      await dragCard(page, "Night market", "Snorkelling");
      await expect(day.locator(TICKET)).toHaveText([/Night market/, /Snorkelling/]);

      // The row asks for an order that persists for every member, and a
      // reload is the cheapest proof it reached Postgres rather than state.
      await page.reload();
      await expect(day.locator(TICKET)).toHaveText([/Night market/, /Snorkelling/]);
    } finally {
      await deleteTrip(page, trip.id, trip.name);
    }
  });

  test("TC-C13 drag an activity to another day", async ({ page }) => {
    // Builds a real trip through the UI and tears it down again, which is a
    // dozen server round trips. Under full parallelism that outgrows the
    // default 30s; test.slow() triples it rather than making the suite serial.
    test.slow();
    const trip = await createTrip(page, "Drag across days");

    try {
      await addActivity(page, 0, "Ferry tickets");
      await addActivity(page, 1, "Old town walk");

      await expect(rail(page, 0).locator(TICKET)).toHaveCount(1);

      await dragCard(page, "Ferry tickets", "Old town walk");

      await expect(rail(page, 0).locator(TICKET)).toHaveCount(0);
      await expect(rail(page, 1).locator(TICKET)).toHaveCount(2);

      await page.reload();
      await expect(rail(page, 1).getByText("Ferry tickets")).toBeVisible();
      await expect(rail(page, 0).locator(TICKET)).toHaveCount(0);
    } finally {
      await deleteTrip(page, trip.id, trip.name);
    }
  });

  test.fixme("TC-C14 place and expense links from an activity", async () => {});

  test("TC-C15 an idea can be captured with no day at all", async ({ page }) => {
    test.slow();
    const trip = await createTrip(page, "Pool capture");

    try {
      await addIdea(page, "Thuê xe máy");

      // In the pool, and on no rail — the point of the row.
      await expect(pool(page).locator(TICKET)).toHaveCount(1);
      await expect(rail(page, 0).locator(TICKET)).toHaveCount(0);

      await page.reload();
      await expect(pool(page).getByText("Thuê xe máy")).toBeVisible();
    } finally {
      await deleteTrip(page, trip.id, trip.name);
    }
  });

  test("TC-C16 / TC-C17 an idea moves between the pool and a day", async ({ page }) => {
    test.slow();
    const trip = await createTrip(page, "Pool round trip");

    try {
      await addIdea(page, "Ăn bún bò");

      await dragOnto(page, "Ăn bún bò", rail(page, 0));
      await expect(rail(page, 0).locator(TICKET)).toHaveCount(1);
      await expect(pool(page).locator(TICKET)).toHaveCount(0);

      await page.reload();
      await expect(rail(page, 0).getByText("Ăn bún bò")).toBeVisible();

      // And back again. Dragging never edits the clock (§9, 2026-07-28), so a
      // card returning to the pool keeps whatever time it had.
      await dragOnto(page, "Ăn bún bò", pool(page));
      await expect(pool(page).locator(TICKET)).toHaveCount(1);
      await expect(rail(page, 0).locator(TICKET)).toHaveCount(0);

      await page.reload();
      await expect(pool(page).getByText("Ăn bún bò")).toBeVisible();
      await expect(rail(page, 0).locator(TICKET)).toHaveCount(0);
    } finally {
      await deleteTrip(page, trip.id, trip.name);
    }
  });

  test("TC-C18 / TC-C19 the time picker seeds from the day and fills a duration", async ({
    page,
  }) => {
    test.slow();
    const trip = await createTrip(page, "Time picker");

    try {
      await addTimedActivity(page, 0, "Đại Nội", "09:00", "11:30");
      await addActivity(page, 0, "Chợ Đông Ba");

      const market = page.locator(TICKET, { hasText: "Chợ Đông Ba" });
      await market.getByRole("button", { name: /Set a time for/ }).click();

      // Seeded from the end of what is already latest that day, not a default
      // of 09:00 — tapping down a list of ideas should chain them.
      await expect(page.getByLabel("Starts")).toHaveValue("11:30");

      await page.getByRole("button", { name: "2h" }).click();
      await expect(page.getByLabel("Ends")).toHaveValue("13:30");

      await page.getByRole("button", { name: "Save time" }).click();
      await expect(market.getByText("11:30 – 13:30")).toBeVisible();

      await page.reload();
      await expect(
        page.locator(TICKET, { hasText: "Chợ Đông Ba" }).getByText("11:30 – 13:30"),
      ).toBeVisible();
    } finally {
      await deleteTrip(page, trip.id, trip.name);
    }
  });

  test("TC-C20 overlapping times warn without blocking the save", async ({ page }) => {
    test.slow();
    const trip = await createTrip(page, "Time clash");

    try {
      await addTimedActivity(page, 0, "Đại Nội", "09:00", "11:30");
      await addActivity(page, 0, "Chợ Đông Ba");

      const market = page.locator(TICKET, { hasText: "Chợ Đông Ba" });
      await market.getByRole("button", { name: /Set a time for/ }).click();

      await page.getByLabel("Starts").fill("10:00");
      await page.getByLabel("Ends").fill("12:00");
      await expect(page.getByText(/Overlaps Đại Nội/)).toBeVisible();

      // A warning, not a wall: two things at once is a group splitting up.
      await page.getByRole("button", { name: "Save time" }).click();
      await expect(market.getByText("10:00 – 12:00")).toBeVisible();

      await page.reload();
      await expect(
        page.locator(TICKET, { hasText: "Chợ Đông Ba" }).getByText("10:00 – 12:00"),
      ).toBeVisible();
    } finally {
      await deleteTrip(page, trip.id, trip.name);
    }
  });

  test("TC-C21 clearing the start time clears the end", async ({ page }) => {
    test.slow();
    const trip = await createTrip(page, "Clear time");

    try {
      await addTimedActivity(page, 0, "Đại Nội", "09:00", "11:30");

      const card = page.locator(TICKET, { hasText: "Đại Nội" });
      await expect(card.getByText("09:00 – 11:30")).toBeVisible();

      // "Clear time" only appears on a card that has one — an untimed card
      // offers Cancel in the same slot.
      await card.getByRole("button", { name: /Change the time for/ }).click();
      await page.getByRole("button", { name: "Clear time" }).click();

      // Both go, not just the start: end_time without a start is not a state
      // the CHECK constraint allows, so the action nulls the pair.
      await expect(card.getByText("09:00 – 11:30")).toHaveCount(0);
      await expect(card.getByText("11:30")).toHaveCount(0);
      await expect(card.getByRole("button", { name: /Set a time for/ })).toBeVisible();

      await page.reload();
      const after = page.locator(TICKET, { hasText: "Đại Nội" });
      await expect(after.getByRole("button", { name: /Set a time for/ })).toBeVisible();
    } finally {
      await deleteTrip(page, trip.id, trip.name);
    }
  });
});

/**
 * Drag one card's grip onto another card.
 *
 * Stepped moves are not decoration: the pointer sensor waits for 8px of travel
 * before it treats the gesture as a drag (timeline-board.tsx), and a single
 * jump to the destination arrives as one event that never crosses that
 * threshold in a way dnd-kit sees. The last small nudge lets its collision pass
 * settle on the target before the button comes up.
 *
 * Then it waits for the move to reach the server. The drop paints optimistically
 * and the action runs in a transition, so reloading straight after the drop
 * races a request still in flight — and the reload wins often enough to look
 * like a persistence bug. Waiting also means a drag that resolved to a no-op
 * fails here, loudly, instead of passing the assertion on the paint alone.
 */
async function dragCard(page: Page, from: string, onto: string) {
  await dragOnto(page, from, page.locator(TICKET, { hasText: onto }));
}

/**
 * Drag a card's grip onto any drop target — another card, a day rail, or the
 * pool. Aims near the top of a container rather than its centre, because a tall
 * empty rail's centre can sit below the fold.
 */
async function dragOnto(page: Page, from: string, target: Locator) {
  const grip = page
    .locator(TICKET, { hasText: from })
    .getByRole("button", { name: new RegExp(`: ${from}$`) });

  const start = await grip.boundingBox();
  const end = await target.boundingBox();
  if (!start || !end) throw new Error(`No box for "${from}" or its target.`);

  const x = end.x + end.width / 2;
  const y = end.y + Math.min(40, end.height / 2);

  await page.mouse.move(start.x + start.width / 2, start.y + start.height / 2);
  await page.mouse.down();
  await page.mouse.move(x, y, { steps: 12 });
  await page.mouse.move(x, y + 2, { steps: 4 });

  // Server actions POST to the page's own URL.
  const moved = page.waitForResponse(
    (r) => r.request().method() === "POST" && r.url().includes("/timeline"),
    { timeout: 10_000 },
  );
  await page.mouse.up();
  await moved;
}
