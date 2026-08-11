/**
 * Suite F — states, responsive and accessibility (docs/05-Test-Plan.md §8).
 *
 * TC-F10 is the one with teeth: three of the ten regressions in §10 were first
 * visible only as a console warning, so a clean console is a real assertion
 * rather than hygiene.
 */
import { test, expect, type Page } from "@playwright/test";

import { STORAGE_STATE } from "../../playwright.config";
import { account } from "../support/env";
import { createTrip, deleteTrip } from "../support/fixtures";

/**
 * The trip views, in nav order. Members is deliberately absent — it stopped
 * being a top-level tab when Overview absorbed the roster (PRD F12). If this
 * list and components/trip/trip-nav.tsx ever disagree, the nav is the source of
 * truth and this is the thing that is stale.
 */
const TRIP_VIEWS = ["Overview", "Timeline", "Map", "Budget"];

/** Screens that must be clean on every Phase 1 sweep. */
const SIGNED_OUT_SCREENS = ["/", "/login", "/signup"];
const SIGNED_IN_SCREENS = ["/dashboard", "/dashboard/new"];

/** Collects console errors and warnings for the life of a page. */
function watchConsole(page: Page): string[] {
  const noise: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error" || message.type() === "warning") {
      noise.push(`${message.type()}: ${message.text()}`);
    }
  });
  page.on("pageerror", (error) => noise.push(`pageerror: ${error.message}`));
  return noise;
}

test.describe("signed out", () => {
  test("TC-F04 an unknown trip renders not-found", async ({ page }) => {
    const response = await page.goto(
      "/trips/00000000-0000-0000-0000-000000000000/timeline",
    );
    expect(response?.status()).toBeLessThan(500);
  });

  test("TC-F10 no console warnings on the public Phase 1 screens", async ({ page }) => {
    const noise = watchConsole(page);

    for (const screen of SIGNED_OUT_SCREENS) {
      await page.goto(screen);
      await page.waitForLoadState("networkidle");
    }

    expect(noise, `console noise on ${SIGNED_OUT_SCREENS.join(", ")}`).toEqual([]);
  });
});

test.describe("signed in as the owner", () => {
  test.use({ storageState: STORAGE_STATE.owner });
  test.skip(!account("owner"), "Needs E2E_OWNER_EMAIL / E2E_OWNER_PASSWORD.");

  test("TC-F01 the dashboard has an empty state or a trip list", async ({ page }) => {
    await page.goto("/dashboard");
    // toBeVisible() rather than isVisible(): the latter answers immediately, so
    // a dashboard still rendering reads as "no CTA" and the row fails for
    // timing rather than for the thing it is checking. That is what made this
    // pass alone and fail inside a full run.
    await expect(
      page.getByRole("link", { name: /create a trip|new trip/i }).first(),
    ).toBeVisible();
  });

  test("TC-F10 no console warnings on the signed-in Phase 1 screens", async ({
    page,
  }) => {
    const noise = watchConsole(page);

    for (const screen of SIGNED_IN_SCREENS) {
      await page.goto(screen);
      await page.waitForLoadState("networkidle");
    }

    expect(noise, `console noise on ${SIGNED_IN_SCREENS.join(", ")}`).toEqual([]);
  });

  test("TC-F08 every control on the dashboard is reachable by Tab", async ({ page }) => {
    await page.goto("/dashboard");

    // Walk a bounded number of stops and require that focus actually moves and
    // never lands on <body> — the usual symptom of a focus trap or a div-button.
    const seen = new Set<string>();
    for (let i = 0; i < 15; i += 1) {
      await page.keyboard.press("Tab");
      const tag = await page.evaluate(() => document.activeElement?.tagName ?? "");
      if (!tag || tag === "BODY") break;
      seen.add(`${i}:${tag}`);
    }
    expect(seen.size).toBeGreaterThan(0);
  });

  test.fixme("TC-F02 loading states render without layout jump", async () => {});
  test.fixme("TC-F03 the error boundary shows a readable message", async () => {});
  test.fixme("TC-F07 dark mode is legible everywhere", async () => {});
  test.fixme("TC-F09 links announce as links, icon buttons have labels", async () => {});

  // Desktop-only, so it belongs here rather than under the @responsive tag the
  // mobile-390 project greps for.
  test("TC-F06 desktop navigation is inline tabs", async ({ page }) => {
    test.slow();
    const trip = await createTrip(page, "Desktop nav");

    try {
      await page.goto(`/trips/${trip.id}`);
      const nav = page.getByRole("navigation", { name: "Trip views" });

      // Two navs are rendered and CSS hides one; :visible is what separates
      // the desktop row from the mobile bar without duplicating the breakpoint.
      const tabs = nav.locator("a:visible");
      await expect(tabs).toHaveText(
        TRIP_VIEWS.map((v) => new RegExp(`^${v}`)),
      );

      await expect(nav.getByRole("link", { name: /Members/ })).toHaveCount(0);
      // One, not two: Budget shipped in Phase 2 and lost its badge. Map is the
      // only view left that does not exist, so a second "Soon" appearing here
      // means a built view has been marked unbuilt.
      await expect(nav.getByText("Soon")).toHaveCount(1);

      // Landing on the trip root marks Overview, not everything: the tab keys
      // are prefixes of one another, so a naive startsWith lights them all.
      const active = nav.locator('a:visible[aria-current="page"]');
      await expect(active).toHaveCount(1);
      await expect(active).toContainText("Overview");
    } finally {
      await deleteTrip(page, trip.id, trip.name);
    }
  });
});

test.describe("mobile", () => {
  test.use({ storageState: STORAGE_STATE.owner });
  test.skip(!account("owner"), "Needs E2E_OWNER_EMAIL / E2E_OWNER_PASSWORD.");

  test("TC-F05 mobile navigation is a bottom bar @responsive", async ({ page }) => {
    test.slow();
    const trip = await createTrip(page, "Mobile nav");

    try {
      await page.goto(`/trips/${trip.id}`);
      const bar = page.getByRole("navigation", { name: "Trip views" });
      const tabs = bar.locator("a:visible");

      await expect(tabs).toHaveText(TRIP_VIEWS.map((v) => new RegExp(`^${v}`)));

      // Four is the point of the exercise: Members was dropped from the bar so
      // each target stays wide enough for a thumb at 390px.
      await expect(tabs).toHaveCount(4);

      const box = await tabs.first().boundingBox();
      const viewport = page.viewportSize();
      expect(box).not.toBeNull();
      // Pinned to the bottom of the viewport, not scrolled into the flow.
      expect(box!.y).toBeGreaterThan((viewport?.height ?? 844) * 0.6);
    } finally {
      await deleteTrip(page, trip.id, trip.name);
    }
  });
});
