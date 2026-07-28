/**
 * Signs in once per role and parks the cookie jar for the other projects.
 *
 * Roles whose credentials are absent from the environment write an empty
 * storage state instead of failing, so the suite degrades to "the signed-out
 * tests still run" rather than collapsing.
 */
import { test as setup, expect } from "@playwright/test";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

import { STORAGE_STATE } from "../playwright.config";
import { account, type Role } from "./support/env";

const EMPTY_STATE = JSON.stringify({ cookies: [], origins: [] });

for (const role of ["owner", "editor", "viewer"] as Role[]) {
  setup(`authenticate as ${role}`, async ({ page }) => {
    const file = STORAGE_STATE[role];
    mkdirSync(dirname(file), { recursive: true });

    const creds = account(role);
    if (!creds) {
      writeFileSync(file, EMPTY_STATE);
      setup.skip(true, `No E2E_${role.toUpperCase()}_EMAIL/PASSWORD set.`);
      return;
    }

    await page.goto("/login");
    await page.getByLabel("Email").fill(creds.email);
    await page.getByLabel("Password").fill(creds.password);
    await page.getByRole("button", { name: "Sign in" }).click();

    // The redirect to /dashboard is the only reliable signal that the session
    // cookie was actually set — the form clears optimistically either way.
    await expect(page).toHaveURL(/\/dashboard/, { timeout: 15_000 });
    await page.context().storageState({ path: file });
  });
}
