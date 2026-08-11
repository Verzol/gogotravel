/**
 * Suite A — accounts and session (docs/05-Test-Plan.md §3).
 *
 * The default context here is signed OUT; specs that need a session opt in with
 * `test.use({ storageState: STORAGE_STATE.owner })`. That way the redirect and
 * open-redirect checks cannot accidentally pass because a cookie was lying
 * around from another spec.
 */
import { test, expect } from "@playwright/test";

import { STORAGE_STATE } from "../../playwright.config";
import { account } from "../support/env";
import { openMenu } from "../support/fixtures";

test.describe("signed out", () => {
  test("TC-A03 password shorter than 6 characters fails client-side", async ({
    page,
  }) => {
    let reachedSupabase = false;
    await page.route("**/auth/v1/signup**", (route) => {
      reachedSupabase = true;
      return route.abort();
    });

    await page.goto("/signup");
    await page.getByLabel("Name").fill("Mai Nguyen");
    await page.getByLabel("Email").fill("qa+a03@example.com");
    await page.getByLabel("Password").fill("abc");
    await page.getByRole("button", { name: "Create account" }).click();

    // minLength={6} means the browser refuses the submit outright, which is
    // what "no request reaches Supabase" in the plan actually depends on.
    const tooShort = await page
      .locator("#password")
      .evaluate((el: HTMLInputElement) => el.validity.tooShort);
    expect(tooShort).toBe(true);
    expect(reachedSupabase).toBe(false);
    await expect(page).toHaveURL(/\/signup/);
  });

  test("TC-A04 malformed email fails validation", async ({ page }) => {
    await page.goto("/signup");
    await page.getByLabel("Name").fill("Mai Nguyen");
    await page.getByLabel("Email").fill("not-an-email");
    await page.getByLabel("Password").fill("hunter2x");
    await page.getByRole("button", { name: "Create account" }).click();

    const badEmail = await page
      .locator("#email")
      .evaluate((el: HTMLInputElement) => el.validity.typeMismatch);
    expect(badEmail).toBe(true);
    await expect(page).toHaveURL(/\/signup/);
  });

  test("TC-A07 wrong password does not reveal which half was wrong", async ({
    page,
  }) => {
    const creds = account("owner");
    test.skip(!creds, "Needs E2E_OWNER_EMAIL / E2E_OWNER_PASSWORD.");

    await page.goto("/login");
    await page.getByLabel("Email").fill(creds!.email);
    await page.getByLabel("Password").fill("definitely-the-wrong-password");
    await page.getByRole("button", { name: "Sign in" }).click();

    await expect(
      page.getByText("That email and password don't match."),
    ).toBeVisible();
    // The message must not name the email or the password specifically.
    await expect(page.getByText(/no account with that email/i)).toHaveCount(0);
    await expect(page).toHaveURL(/\/login/);
  });

  test("TC-A09 a protected route redirects with a next param", async ({ page }) => {
    await page.goto("/dashboard");
    await expect(page).toHaveURL(/\/login\?next=/);
    expect(decodeURIComponent(page.url())).toContain("next=/dashboard");
  });

  test("TC-A10 next preserves the query string", async ({ page }) => {
    const target = "/trips/00000000-0000-0000-0000-000000000000/timeline?tab=x";
    await page.goto(target);

    await expect(page).toHaveURL(/\/login\?next=/);
    const next = new URL(page.url()).searchParams.get("next") ?? "";
    expect(next).toContain("?tab=x");
  });

  test("TC-A13 an absolute URL in next is not honoured", async ({ page }) => {
    const creds = account("owner");
    test.skip(!creds, "Needs E2E_OWNER_EMAIL / E2E_OWNER_PASSWORD.");

    await page.goto("/login?next=https://example.com");
    await page.getByLabel("Email").fill(creds!.email);
    await page.getByLabel("Password").fill(creds!.password);
    await page.getByRole("button", { name: "Sign in" }).click();

    await expect(page).toHaveURL(/\/dashboard/, { timeout: 15_000 });
    expect(page.url()).not.toContain("example.com");
  });

  test("TC-A14 a protocol-relative URL in next is not honoured", async ({ page }) => {
    const creds = account("owner");
    test.skip(!creds, "Needs E2E_OWNER_EMAIL / E2E_OWNER_PASSWORD.");

    await page.goto("/login?next=//example.com");
    await page.getByLabel("Email").fill(creds!.email);
    await page.getByLabel("Password").fill(creds!.password);
    await page.getByRole("button", { name: "Sign in" }).click();

    await expect(page).toHaveURL(/\/dashboard/, { timeout: 15_000 });
    expect(page.url()).not.toContain("example.com");
  });

  test("TC-A06 login with correct credentials lands on the dashboard", async ({
    page,
  }) => {
    const creds = account("owner");
    test.skip(!creds, "Needs E2E_OWNER_EMAIL / E2E_OWNER_PASSWORD.");

    await page.goto("/login");
    await page.getByLabel("Email").fill(creds!.email);
    await page.getByLabel("Password").fill(creds!.password);
    await page.getByRole("button", { name: "Sign in" }).click();

    await expect(page).toHaveURL(/\/dashboard/, { timeout: 15_000 });
  });

  // Creates a real, unconfirmed account in the cloud project every time it
  // runs, so it is opt-in rather than part of the default sweep.
  test("TC-A01 sign up creates no session until the email is confirmed", async ({
    page,
  }) => {
    test.skip(
      process.env.E2E_ALLOW_SIGNUP !== "1",
      "Set E2E_ALLOW_SIGNUP=1 — this creates a real account.",
    );

    const stamp = Date.now();
    await page.goto("/signup");
    await page.getByLabel("Name").fill("Mai Nguyen");
    await page.getByLabel("Email").fill(`qa+a01-${stamp}@example.com`);
    await page.getByLabel("Password").fill("hunter2x");
    await page.getByRole("button", { name: "Create account" }).click();

    await expect(page.getByText("Confirm your email")).toBeVisible();

    // No session: the protected route must still bounce.
    await page.goto("/dashboard");
    await expect(page).toHaveURL(/\/login/);
  });

  test.fixme("TC-A02 duplicate email is rejected on the email field", async () => {
    // Needs a known-confirmed account whose email is safe to re-submit.
  });
  test.fixme("TC-A08 an unconfirmed account gets the confirmation message", async () => {
    // Needs a permanently unconfirmed fixture account.
  });
});

test.describe("signed in as the owner", () => {
  test.use({ storageState: STORAGE_STATE.owner });

  test("TC-A11 a signed-in user is bounced away from /login", async ({ page }) => {
    test.skip(!account("owner"), "Needs E2E_OWNER_EMAIL / E2E_OWNER_PASSWORD.");

    await page.goto("/login");
    await expect(page).toHaveURL(/\/dashboard/);
  });

  test.fixme("TC-A05 display name drives the avatar initials", async () => {
    // Needs an account whose display name is known to be "Mai Nguyen".
  });
});

/**
 * Sign out gets its own account on purpose.
 *
 * `supabase.auth.signOut()` defaults to **global** scope, so it revokes every
 * refresh token the user has — not just this browser's. Run as the owner and
 * it silently destroys the session of every other owner test in the same run;
 * they then land on /login and fail with symptoms that look like broken
 * selectors (an empty timeline, a missing menu) rather than a lost session.
 * Nothing else uses the editor's cookie jar, so the blast radius is this file.
 */
test.describe("signing out", () => {
  test.use({ storageState: STORAGE_STATE.editor });

  // Carries REG-11 too: this test running on its own account IS the guard.
  // Move it back to the owner and the regression returns immediately.
  test("TC-A12 / REG-11 sign out clears the session and survives Back", async ({
    page,
  }) => {
    test.skip(!account("editor"), "Needs E2E_EDITOR_EMAIL / E2E_EDITOR_PASSWORD.");

    const errors: string[] = [];
    page.on("console", (message) => {
      if (message.type() === "error") errors.push(message.text());
    });

    await page.goto("/dashboard");
    // REG-07: opening this menu used to crash, which made sign out unreachable.
    //
    // Through openMenu rather than a bare click: this is a dropdown opened
    // straight after a navigation, which is the hydration race that makes a
    // click land and do nothing. Sign out is a <button type="submit"> carrying
    // role="menuitem", so it is NOT reachable via getByRole("button") — the
    // same link/button confusion REG-02 guards against, from the test side.
    await (await openMenu(page, "Account menu", /sign out/i)).click();

    await expect(page).toHaveURL(/\/login/, { timeout: 15_000 });
    expect(errors, "the account menu must not log a console error").toEqual([]);

    await page.goBack();
    await expect(page).toHaveURL(/\/login/);
  });
});
