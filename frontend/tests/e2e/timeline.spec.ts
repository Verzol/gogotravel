/**
 * Suite C — timeline (docs/05-Test-Plan.md §5).
 *
 * Most rows here still need an activity fixture or a second role. TC-C12 and
 * TC-C13 no longer do: build step 6 landed the drag client, so they build their
 * own trip, drag, and clean up after themselves.
 */
import { test, expect, type Page } from "@playwright/test";

import { STORAGE_STATE } from "../../playwright.config";
import { account } from "../support/env";
import {
  TICKET,
  addActivity,
  createTrip,
  deleteTrip,
  joinAs,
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

      // Every way to change the day is gone: add, the per-card menu, the grip.
      await expect(viewer.getByRole("button", { name: /Add (the first thing|to this day)/ })).toHaveCount(0);
      await expect(viewer.getByRole("button", { name: /^Actions for/ })).toHaveCount(0);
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
  test.fixme("TC-C06 add an activity with time, category and notes", async () => {});
  test.fixme("TC-C07 an empty activity title is refused", async () => {});
  test.fixme("TC-C08 an invalid time is refused", async () => {});
  test.fixme("TC-C09 a status change persists", async () => {});
  test.fixme("TC-C10 editing an activity persists", async () => {});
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
  const grip = page
    .locator(TICKET, { hasText: from })
    .getByRole("button", { name: new RegExp(`: ${from}$`) });
  const target = page.locator(TICKET, { hasText: onto });

  const start = await grip.boundingBox();
  const end = await target.boundingBox();
  if (!start || !end) throw new Error(`No box for "${from}" or "${onto}".`);

  await page.mouse.move(start.x + start.width / 2, start.y + start.height / 2);
  await page.mouse.down();
  await page.mouse.move(end.x + end.width / 2, end.y + end.height / 2, { steps: 12 });
  await page.mouse.move(end.x + end.width / 2, end.y + end.height / 2 + 2, { steps: 4 });

  // Server actions POST to the page's own URL.
  const moved = page.waitForResponse(
    (r) => r.request().method() === "POST" && r.url().includes("/timeline"),
    { timeout: 10_000 },
  );
  await page.mouse.up();
  await moved;
}
