/**
 * §10 — the regression checklist. Things already found and fixed, which must
 * stay fixed.
 *
 * REG-01/02/03/07 are all observable from the browser, which makes them the
 * cheapest real coverage in the whole plan: they are pure DOM and console
 * assertions with no fixtures behind them.
 */
import { test, expect } from "@playwright/test";

import { openMenu } from "../support/fixtures";

import { STORAGE_STATE } from "../../playwright.config";
import { account } from "../support/env";

test.describe("signed out", () => {
  test("REG-01 no Base UI nativeButton warning on the public screens", async ({
    page,
  }) => {
    const noise: string[] = [];
    page.on("console", (message) => {
      if (/nativeButton|expected a native/i.test(message.text())) {
        noise.push(message.text());
      }
    });

    for (const screen of ["/", "/login", "/signup"]) {
      await page.goto(screen);
      await page.waitForLoadState("networkidle");
    }
    expect(noise).toEqual([]);
  });

  test("REG-02 button-styled links are still links", async ({ page }) => {
    await page.goto("/");

    const anchors = page.locator("a");
    const count = await anchors.count();
    test.skip(count === 0, "No links on the landing page to check.");

    for (let i = 0; i < count; i += 1) {
      const anchor = anchors.nth(i);
      // The fix for REG-01 must not have turned links into buttons: an <a>
      // carrying role="button" loses "open in new tab" and announces wrongly.
      await expect(anchor).not.toHaveAttribute("role", "button");
      await expect(anchor).not.toHaveAttribute("type", "button");
    }
  });
});

test.describe("signed in as the owner", () => {
  test.use({ storageState: STORAGE_STATE.owner });
  test.skip(!account("owner"), "Needs E2E_OWNER_EMAIL / E2E_OWNER_PASSWORD.");

  test("REG-03 / REG-07 the account menu opens without a console error", async ({
    page,
  }) => {
    const noise: string[] = [];
    page.on("console", (message) => {
      if (message.type() === "error") noise.push(message.text());
    });
    page.on("pageerror", (error) => noise.push(error.message));

    await page.goto("/dashboard");
    // openMenu, not a bare click: a dropdown opened straight after a
    // navigation can be clicked before the component hydrates, and the click
    // lands and does nothing. This spec failed exactly that way in a full run
    // on 2026-08-10 while passing alone.
    await openMenu(page, "Account menu", /sign out/i);

    // MenuGroupContext is the exact throw that made sign out unreachable, so
    // the menu rendering at all is the assertion. Sign out carries
    // role="menuitem", not role="button".
    await expect(page.getByRole("menu")).toBeVisible();
    await expect(page.getByRole("menuitem", { name: /sign out/i })).toBeVisible();
    expect(noise).toEqual([]);
  });

  test.fixme("REG-04 the delete confirmation ignores a tampered expectedName", async () => {});
  test.fixme("REG-05 trips.description round-trips", async () => {});
  test.fixme("REG-06 no raw Postgres text reaches the UI", async () => {});
  test.fixme("REG-08 action failures log a usable message", async () => {});
  test.fixme("REG-09 create, edit and delete a trip without a 42501", async () => {});
  test.fixme("REG-10 the oldest account can still create a trip", async () => {});
});
