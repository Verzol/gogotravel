/**
 * Suite B — trips (docs/05-Test-Plan.md §4).
 *
 * TC-B01 is the flagship: it is the one flow anyone has actually walked, and
 * the day count it asserts has never been counted by a human. Everything that
 * needs a second role (B16) or an SQL-inserted activity (B11, B12) stays a
 * fixme until the invite flow lands.
 */
import { test, expect, type Page } from "@playwright/test";

import { STORAGE_STATE } from "../../playwright.config";
import { account } from "../support/env";
import {
  addActivity,
  createTrip as createTripFixture,
  deleteTrip as deleteTripFixture,
  joinAs,
  rail,
} from "../support/fixtures";

/**
 * "YYYY-MM-DD" for N days either side of today, N negative for the past.
 *
 * Deliberately hand-rolled rather than imported from lib/trips/schedule.ts: a
 * countdown test that generates its dates with the same code it is checking
 * would agree with itself no matter what either side did.
 */
function isoDaysFromToday(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() + days);
  const m = `${d.getMonth() + 1}`.padStart(2, "0");
  const day = `${d.getDate()}`.padStart(2, "0");
  return `${d.getFullYear()}-${m}-${day}`;
}

const TRIP_HERO = '[data-testid="trip-hero"]';
const TRIP_CARD = '[data-testid="trip-card"]';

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
    const response = await page.goto(
      "/trips/00000000-0000-0000-0000-000000000000/timeline",
    );

    // Both halves matter. The status is what a crawler and TC-D12 read; the
    // copy is what a person reads, and for a long time only the first was
    // right — notFound() thrown from the trip layout bubbled past this
    // boundary to the framework's bare 404.
    expect(response?.status()).toBe(404);
    // The heading is typeset with a curly apostrophe, so match around it
    // rather than pasting a character that looks identical in a diff.
    await expect(page.getByText(/This trip isn.t available/)).toBeVisible();
  });

  test("TC-B08 rename and destination change propagate", async ({ page }) => {
    // Builds a real trip through the UI and tears it down again, which is a
    // dozen server round trips. Under full parallelism that outgrows the
    // default 30s; test.slow() triples it rather than making the suite serial.
    test.slow();
    const trip = await createTripFixture(page, "Before rename");

    try {
      await openSettings(page, trip.id);
      await page.getByLabel("Trip name").fill("After rename");
      await page.getByLabel("Destination").fill("Hanoi, Vietnam");
      await page.getByRole("button", { name: "Save changes" }).click();

      // The header is rendered by the trip layout, so this also proves the
      // action's revalidatePath(..., "layout") reaches further than the page.
      await expect(page.getByRole("heading", { name: "After rename" })).toBeVisible();
      await expect(page.getByText("Hanoi, Vietnam")).toBeVisible();

      await page.goto("/dashboard");
      await expect(page.getByText("After rename")).toBeVisible();
    } finally {
      await deleteTripFixture(page, trip.id, "After rename");
    }
  });

  test("TC-B09 extending the range appends empty days", async ({ page }) => {
    // Builds a real trip through the UI and tears it down again, which is a
    // dozen server round trips. Under full parallelism that outgrows the
    // default 30s; test.slow() triples it rather than making the suite serial.
    test.slow();
    const trip = await createTripFixture(page, "Extend me", {
      start: "2026-09-01",
      end: "2026-09-02",
    });

    try {
      await expect(rail(page, 0)).toBeVisible();
      await expect(page.locator('section[aria-labelledby^="day-"]')).toHaveCount(2);

      await openSettings(page, trip.id);
      await page.getByLabel("End date").fill("2026-09-04");
      await page.getByRole("button", { name: "Save changes" }).click();
      await expect(page.getByText("Trip updated.")).toBeVisible();

      await page.goto(`/trips/${trip.id}/timeline`);
      await expect(page.locator('section[aria-labelledby^="day-"]')).toHaveCount(4);
    } finally {
      await deleteTripFixture(page, trip.id, trip.name);
    }
  });

  test("TC-B10 shortening past an empty day saves without a dialog", async ({ page }) => {
    // Builds a real trip through the UI and tears it down again, which is a
    // dozen server round trips. Under full parallelism that outgrows the
    // default 30s; test.slow() triples it rather than making the suite serial.
    test.slow();
    const trip = await createTripFixture(page, "Shorten empty", {
      start: "2026-09-01",
      end: "2026-09-03",
    });

    try {
      await openSettings(page, trip.id);
      await page.getByLabel("End date").fill("2026-09-02");
      await page.getByRole("button", { name: "Save changes" }).click();

      // Nothing was planned on the dropped day, so trip_days_at_risk reports
      // no activities and the save goes through unasked (PRD F2 AC5).
      await expect(page.getByText("Trip updated.")).toBeVisible();
      await expect(page.getByRole("button", { name: "Save anyway" })).toHaveCount(0);

      await page.goto(`/trips/${trip.id}/timeline`);
      await expect(page.locator('section[aria-labelledby^="day-"]')).toHaveCount(2);
    } finally {
      await deleteTripFixture(page, trip.id, trip.name);
    }
  });

  test("TC-B11 shortening past a day with content is refused first", async ({ page }) => {
    // Builds a real trip through the UI and tears it down again, which is a
    // dozen server round trips. Under full parallelism that outgrows the
    // default 30s; test.slow() triples it rather than making the suite serial.
    test.slow();
    const trip = await createTripFixture(page, "Shorten planned");

    try {
      await addActivity(page, 1, "Booked already");

      await openSettings(page, trip.id);
      await page.getByLabel("End date").fill("2026-09-01");
      await page.getByRole("button", { name: "Save changes" }).click();

      // The refusal has to name what would be lost, not just say no.
      await expect(page.getByText(/drop 1 day .*1 activity/i)).toBeVisible();
      await expect(page.getByRole("button", { name: "Save anyway" })).toBeVisible();

      // And nothing has changed yet.
      await page.goto(`/trips/${trip.id}/timeline`);
      await expect(page.locator('section[aria-labelledby^="day-"]')).toHaveCount(2);
      await expect(page.getByText("Booked already")).toBeVisible();
    } finally {
      await deleteTripFixture(page, trip.id, trip.name);
    }
  });

  test("TC-B12 save anyway deletes the at-risk days", async ({ page }) => {
    // Builds a real trip through the UI and tears it down again, which is a
    // dozen server round trips. Under full parallelism that outgrows the
    // default 30s; test.slow() triples it rather than making the suite serial.
    test.slow();
    const trip = await createTripFixture(page, "Save anyway");

    try {
      await addActivity(page, 1, "Will be lost");

      await openSettings(page, trip.id);
      await page.getByLabel("End date").fill("2026-09-01");
      await page.getByRole("button", { name: "Save changes" }).click();
      await expect(page.getByRole("button", { name: "Save anyway" })).toBeVisible();

      // The refusal keeps what was typed, so confirming saves the range that
      // was actually asked for rather than the one the page loaded with.
      await expect(page.getByLabel("End date")).toHaveValue("2026-09-01");

      await page.getByRole("button", { name: "Save anyway" }).click();
      await expect(page.getByText("Trip updated.")).toBeVisible();

      await page.goto(`/trips/${trip.id}/timeline`);
      await expect(page.locator('section[aria-labelledby^="day-"]')).toHaveCount(1);
      await expect(page.getByText("Will be lost")).toHaveCount(0);
    } finally {
      await deleteTripFixture(page, trip.id, trip.name);
    }
  });

  test("TC-B16 a non-owner opening Settings gets a 404", async ({ page, browser }) => {
    // Builds a real trip through the UI and tears it down again, which is a
    // dozen server round trips. Under full parallelism that outgrows the
    // default 30s; test.slow() triples it rather than making the suite serial.
    test.slow();
    test.skip(!account("viewer"), "Needs E2E_VIEWER_* — the second account the role specs join as.");
    const trip = await createTripFixture(page, "Editor cannot settle");
    let joined: Awaited<ReturnType<typeof joinAs>> | null = null;

    try {
      joined = await joinAs(browser, page, trip.id, "editor");
      const editor = joined.page;

      // An editor may change the itinerary, so this is not "no write access" —
      // it is specifically trip settings that are the organizer's alone.
      await editor.goto(`/trips/${trip.id}/timeline`);
      await expect(
        editor.getByRole("button", { name: /Add (the first thing|to this day)/ }).first(),
      ).toBeVisible();
      await expect(editor.getByRole("link", { name: "Settings" })).toHaveCount(0);

      await editor.goto(`/trips/${trip.id}/settings`);
      await expect(editor.getByText(/isn.t available/i)).toBeVisible();
      await expect(editor.getByLabel("Trip name")).toHaveCount(0);
    } finally {
      await joined?.context.close();
      await deleteTripFixture(page, trip.id, trip.name);
    }
  });

  test("TC-B02 / TC-B18 the dashboard card shows range, destination and counts", async ({
    page,
  }) => {
    test.slow();
    // A nearer trip, so the one under test is definitely *not* the lead.
    //
    // The dashboard renders its nearest trip as a hero (trip-hero) and every
    // other one as a card (trip-card), so this row only means anything about
    // cards while something else leads. It used to get that for free from
    // abandoned fixtures, and running it against a genuinely clean account is
    // what showed it up: clearing the leaked trips made this trip the lead and
    // the card vanished. Passing because of litter is not passing.
    const lead = await createTripFixture(page, "Dashboard lead", {
      start: "2026-08-20",
      end: "2026-08-21",
    });
    const trip = await createTripFixture(page, "Dashboard card", {
      start: "2026-09-01",
      end: "2026-09-03",
    });

    try {
      await page.goto("/dashboard");
      const card = page.locator(TRIP_CARD).filter({ hasText: "Dashboard card" });
      await expect(card).toHaveCount(1);

      await expect(card).toContainText("Palawan, Philippines");
      await expect(card).toContainText("1 member");
      // Inclusive: 1–3 September is three days, not two. dayCount() in
      // lib/format.ts is where that +1 lives.
      await expect(card).toContainText("3 days");

      // Budget is absent by design until Phase 2 — an empty or zero total would
      // read as "nothing spent" rather than "not built" (PRD F2 AC4).
      await expect(card).not.toContainText(/budget|total|\$|₫/i);
    } finally {
      await deleteTripFixture(page, trip.id, trip.name);
      await deleteTripFixture(page, lead.id, lead.name);
    }
  });

  test("TC-B20 the nearest trip leads with a countdown", async ({ page }) => {
    test.slow();
    // Five days out, which every other spec's fixture (hardcoded 2026-09-01)
    // is comfortably behind, so this trip is the nearest one on the account and
    // has to lead. Relative rather than hardcoded: a fixed date silently stops
    // testing anything once the calendar passes it.
    const trip = await createTripFixture(page, "Countdown lead", {
      start: isoDaysFromToday(5),
      end: isoDaysFromToday(7),
    });

    try {
      await page.goto("/dashboard");

      // Which trip leads is the whole feature, so assert the lead slot itself
      // rather than "the first link" — that is the Create a trip button.
      const lead = page.locator(TRIP_HERO);
      await expect(lead).toHaveCount(1);
      await expect(lead).toContainText("Countdown lead");
      await expect(lead).toContainText("In 5 days");
    } finally {
      await deleteTripFixture(page, trip.id, trip.name);
    }
  });

  test("TC-B21 a finished trip folds into the past section", async ({ page }) => {
    test.slow();
    const trip = await createTripFixture(page, "Already home", {
      start: isoDaysFromToday(-20),
      end: isoDaysFromToday(-18),
    });

    try {
      await page.goto("/dashboard");

      // Collapsed, not gone. The distinction matters: a finished trip still
      // holds the itinerary, so hiding it outright would lose it.
      const past = page.locator("details");
      await expect(past).toContainText("past trip");
      await expect(
        past.locator(TRIP_CARD).filter({ hasText: "Already home" }),
      ).toHaveCount(1);

      // And it must not be competing for attention at the top. Counting a
      // filtered locator, not `expect(hero).not.toContainText(...)` — the
      // negated form waits for a hero to exist and fails when none does, and
      // "no hero at all" is a legitimate state here. This account holds only
      // past trips whenever the other specs' fixtures happen to be between
      // create and delete, so the negated form failed on timing alone.
      await expect(
        page.locator(TRIP_HERO).filter({ hasText: "Already home" }),
      ).toHaveCount(0);
    } finally {
      await deleteTripFixture(page, trip.id, trip.name);
    }
  });

  test("TC-B22 the trip root is Overview, with a countdown", async ({ page }) => {
    test.slow();
    const trip = await createTripFixture(page, "Overview landing", {
      start: isoDaysFromToday(9),
      end: isoDaysFromToday(12),
    });

    try {
      // The root used to redirect to the timeline. It must not any more.
      await page.goto(`/trips/${trip.id}`);
      await expect(page).toHaveURL(new RegExp(`/trips/${trip.id}$`));
      await expect(page.getByText("In 9 days")).toBeVisible();
      await expect(
        page.getByRole("link", { name: "Open the timeline" }),
      ).toBeVisible();
    } finally {
      await deleteTripFixture(page, trip.id, trip.name);
    }
  });

  test("TC-B23 Overview shows the roster and how full the plan is", async ({
    page,
  }) => {
    test.slow();
    const trip = await createTripFixture(page, "Overview progress", {
      start: isoDaysFromToday(9),
      end: isoDaysFromToday(11),
    });

    try {
      await addActivity(page, 0, "Something on day one");

      await page.goto(`/trips/${trip.id}`);

      // The roster without navigating is the reason Members left the nav.
      await expect(page.locator('[data-testid="overview-member"]')).toHaveCount(1);

      // One of three days has anything on it.
      const progress = page.locator('[data-testid="overview-progress"]');
      await expect(progress).toContainText("1/3");
      await expect(progress).toContainText("still just an idea");
    } finally {
      await deleteTripFixture(page, trip.id, trip.name);
    }
  });

  test("TC-B24 Recently names who added what", async ({ page }) => {
    test.slow();
    const trip = await createTripFixture(page, "Overview recent");

    try {
      await addActivity(page, 0, "Bun bo Hue");

      await page.goto(`/trips/${trip.id}`);
      const recent = page.locator('[data-testid="overview-recent"]');

      // "You" rather than your own name — the list is about people, and the
      // viewer reading their own name back is oddly impersonal.
      await expect(recent).toContainText("You");
      await expect(recent).toContainText("added Bun bo Hue");
      await expect(recent).toContainText("joined the trip");
    } finally {
      await deleteTripFixture(page, trip.id, trip.name);
    }
  });

  test("TC-B25 Members left the nav but stays reachable", async ({ page }) => {
    test.slow();
    const trip = await createTripFixture(page, "Members reachable");

    try {
      await page.goto(`/trips/${trip.id}`);

      const nav = page.getByRole("navigation", { name: "Trip views" });
      await expect(nav.getByRole("link", { name: /Members/ })).toHaveCount(0);

      // Demoted, not deleted: one tap from Overview, and the organizer gets an
      // Invite shortcut so setup did not get slower (PRD F12 AC7).
      await expect(page.getByRole("link", { name: /manage/ })).toBeVisible();
      await page.getByRole("link", { name: "Invite" }).click();
      await expect(page).toHaveURL(new RegExp(`/trips/${trip.id}/members`));
      // By role: the empty-state copy "No invite links yet." also contains the
      // phrase, so a bare text match is two elements.
      await expect(
        page.getByRole("heading", { name: "Invite links" }),
      ).toBeVisible();
    } finally {
      await deleteTripFixture(page, trip.id, trip.name);
    }
  });

  test.fixme("TC-B04 trips longer than a year are refused", async () => {});
  test.fixme("TC-B06 currency round-trips", async () => {});
  test.fixme("TC-B07 the description round-trips into the textarea", async () => {});
  test.fixme("TC-B13 delete with a mistyped name is refused", async () => {});
  test.fixme("TC-B14 delete with the exact name removes the trip", async () => {});
  test.fixme("TC-B15 delete cascades to days, activities and members", async () => {});
  test.fixme("TC-B18 dashboard counts are computed, budget is absent by design", async () => {});
});

/**
 * Open Settings and wait until the form is React's, not just HTML.
 *
 * TripForm keeps the dates in state, and a fill that lands before hydration
 * sets the DOM without React ever seeing it. The submit still carries the typed
 * value, so the first save behaves — but React resets the form once the action
 * resolves, and that reset restores the value the input was mounted with. The
 * symptom is a date that reverts only in the confirm-and-resubmit flow, which
 * reads exactly like a product bug and is not one.
 *
 * The proof used here is a behaviour only React can produce: TripForm disables
 * the submit while the end date precedes the start (the same rule TC-B03
 * checks). If that fires, the handlers are live.
 */
async function openSettings(page: Page, tripId: string) {
  await page.goto(`/trips/${tripId}/settings`);

  const save = page.getByRole("button", { name: "Save changes" });
  const end = page.getByLabel("End date");
  const restore = await end.inputValue();

  // Clearing first matters on a retry: filling the same value twice produces no
  // second change event, so without it only the first attempt could ever pass.
  await expect(async () => {
    await end.fill("");
    await end.fill("2020-01-01");
    await expect(save).toBeDisabled({ timeout: 1_000 });
  }).toPass({ timeout: 15_000 });

  await end.fill(restore);
  await expect(save).toBeEnabled();
}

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
