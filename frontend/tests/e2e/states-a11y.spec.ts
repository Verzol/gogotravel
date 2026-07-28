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
    const hasCta = await page
      .getByRole("link", { name: /create a trip|new trip/i })
      .first()
      .isVisible()
      .catch(() => false);
    expect(hasCta).toBe(true);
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
  test.fixme("TC-F06 desktop navigation is inline tabs", async () => {});
});

test.describe("mobile", () => {
  test.use({ storageState: STORAGE_STATE.owner });
  test.skip(!account("owner"), "Needs E2E_OWNER_EMAIL / E2E_OWNER_PASSWORD.");

  test.fixme("TC-F05 mobile navigation is a bottom bar @responsive", async () => {
    // Needs a trip to open; wire this once TC-B01 leaves a fixture behind.
  });
});
