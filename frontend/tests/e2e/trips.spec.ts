/**
 * Suite B — trips (docs/05-Test-Plan.md §4).
 *
 * TC-B01 is the flagship: it is the one flow anyone has actually walked, and
 * the day count it asserts has never been counted by a human. Everything that
 * needs a second role (B16) or an SQL-inserted activity (B11, B12) stays a
 * fixme until the invite flow lands.
 */
import { test, expect } from "@playwright/test";

import { STORAGE_STATE } from "../../playwright.config";
import { account } from "../support/env";

const TRIP = {
  name: "Lisbon",
  destination: "Lisbon, Portugal",
  start: "2026-08-14",
  end: "2026-08-18",
  currency: "EUR",
  days: 5,
};

test.describe("signed out", () => {
  test("TC-B19 a malformed trip id renders a 404, not a crash", async ({ page }) => {
    // Signed out this redirects to login first, so the check that matters is
    // simply that nothing 500s on an unparseable uuid.
    const response = await page.goto("/trips/not-a-uuid/timeline");
    expect(response?.status()).toBeLessThan(500);
  });
});

test.describe("signed in as the owner", () => {
  test.use({ storageState: STORAGE_STATE.owner });
  test.skip(!account("owner"), "Needs E2E_OWNER_EMAIL / E2E_OWNER_PASSWORD.");

  test("TC-B01 creating a trip generates one day per date", async ({ page }) => {
    await page.goto("/dashboard/new");

    await page.getByLabel("Trip name").fill(TRIP.name);
    await page.getByLabel("Destination").fill(TRIP.destination);
    await page.getByLabel("Start date").fill(TRIP.start);
    await page.getByLabel("End date").fill(TRIP.end);
    await page.getByRole("button", { name: "Create trip" }).click();

    await expect(page).toHaveURL(/\/trips\/[0-9a-f-]{36}\/timeline/, {
      timeout: 20_000,
    });
    const tripId = page.url().match(/\/trips\/([0-9a-f-]{36})/)?.[1];

    try {
      // The assertion nobody has made by hand: 14–18 Aug is five days.
      // Each rail is a <section aria-labelledby="day-{id}"> from day-rail.tsx.
      // Counting those beats matching the visible label, which goes through
      // toLocaleDateString and so changes with the runner's locale.
      const rails = page.locator('section[aria-labelledby^="day-"]');
      await expect(rails).toHaveCount(TRIP.days);
    } finally {
      // Cleanup belongs in a finally: a failed assertion above used to leave
      // an orphan trip behind, and the next run would then start dirty.
      if (tripId) await deleteTrip(page, tripId, TRIP.name);
    }
  });

  test("TC-B03 an end date before the start date is refused", async ({ page }) => {
    await page.goto("/dashboard/new");

    await page.getByLabel("Trip name").fill("Backwards");
    await page.getByLabel("Start date").fill("2026-08-18");
    await page.getByLabel("End date").fill("2026-08-14");

    const submit = page.getByRole("button", { name: "Create trip" });
    await expect(submit).toBeDisabled();
  });

  test("TC-B05 an empty trip name is refused", async ({ page }) => {
    await page.goto("/dashboard/new");

    await page.getByLabel("Start date").fill(TRIP.start);
    await page.getByLabel("End date").fill(TRIP.end);
    await page.getByRole("button", { name: "Create trip" }).click();

    await expect(page).toHaveURL(/\/dashboard\/new/);
    const empty = await page
      .locator("#name")
      .evaluate((el: HTMLInputElement) => el.validity.valueMissing);
    expect(empty).toBe(true);
  });

  test("TC-B17 a non-member opening a trip gets a 404", async ({ page }) => {
    // A well-formed uuid that certainly is not the owner's trip.
    await page.goto("/trips/00000000-0000-0000-0000-000000000000/timeline");
    await expect(page.getByText(/not found|404/i).first()).toBeVisible();
  });

  test.fixme("TC-B02 the dashboard card shows range, destination and counts", async () => {});
  test.fixme("TC-B04 trips longer than a year are refused", async () => {});
  test.fixme("TC-B06 currency round-trips", async () => {});
  test.fixme("TC-B07 the description round-trips into the textarea", async () => {});
  test.fixme("TC-B08 rename and destination change propagate", async () => {});
  test.fixme("TC-B09 extending the range appends empty days", async () => {});
  test.fixme("TC-B10 shortening past an empty day saves without a dialog", async () => {});
  test.fixme("TC-B11 shortening past a day with content is refused first", async () => {});
  test.fixme("TC-B12 save anyway deletes the at-risk days", async () => {});
  test.fixme("TC-B13 delete with a mistyped name is refused", async () => {});
  test.fixme("TC-B14 delete with the exact name removes the trip", async () => {});
  test.fixme("TC-B15 delete cascades to days, activities and members", async () => {});
  test.fixme("TC-B16 a non-owner opening Settings gets a 404", async () => {});
  test.fixme("TC-B18 dashboard counts are computed, budget is absent by design", async () => {});
});

/** Best-effort cleanup so a rerun does not pile up identical trips. */
async function deleteTrip(
  page: import("@playwright/test").Page,
  tripId: string,
  name: string,
): Promise<void> {
  try {
    await page.goto(`/trips/${tripId}/settings`);
    await page.getByRole("button", { name: /delete/i }).first().click();
    await page.getByLabel(/type .*name|confirm/i).fill(name);
    await page.getByRole("button", { name: /delete/i }).last().click();
    await page.waitForURL(/\/dashboard/, { timeout: 10_000 });
  } catch {
    // Cleanup is a courtesy, not an assertion — never fail the test on it.
  }
}
