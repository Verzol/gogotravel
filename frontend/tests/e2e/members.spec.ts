/**
 * Suite D — members and invitations (docs/05-Test-Plan.md §6).
 *
 * The second account is the *viewer* login, never the editor: TC-A12 signs the
 * editor out, and signOut() revokes every refresh token that account holds, so
 * borrowing it here turns any overlapping run into a 90-second hang on a login
 * redirect. That is REG-11, and `joinAs` in ../support/fixtures.ts carries the
 * same warning. Roles are per trip, so one login covers editor and viewer.
 *
 * Every spec builds its own trip through the UI and deletes it in a finally.
 * Most also open a second browser context, so they are two to three times the
 * work of a timeline row — test.slow() where that shows.
 */
import { expect, test } from "@playwright/test";

import { STORAGE_STATE } from "../../playwright.config";
import { account } from "../support/env";
import {
  createInviteLink,
  createTrip,
  deleteTrip,
  joinAs,
} from "../support/fixtures";

const MEMBER_ROW = '[data-testid="member-row"]';
const INVITE_ROW = '[data-testid="invite-row"]';

test.describe("members", () => {
  test.use({ storageState: STORAGE_STATE.owner });
  test.skip(!account("owner"), "Needs E2E_OWNER_EMAIL / E2E_OWNER_PASSWORD.");

  const second = account("viewer");

  test("TC-D01 the roster lists every member with role and attendance", async ({
    page,
    browser,
  }) => {
    test.slow();
    test.skip(!second, "Needs E2E_VIEWER_EMAIL / E2E_VIEWER_PASSWORD.");
    const trip = await createTrip(page, "Roster");

    try {
      const guest = await joinAs(browser, page, trip.id, "editor");
      try {
        await page.goto(`/trips/${trip.id}/members`);
        const rows = page.locator(MEMBER_ROW);
        await expect(rows).toHaveCount(2);

        // Both roles are on screen, each next to a name and an attendance
        // word. Asserting the badges exist is weaker than asserting they sit
        // on the right rows, so pin the organizer's row specifically.
        await expect(rows.filter({ hasText: "Organizer" })).toHaveCount(1);
        await expect(rows.filter({ hasText: "Editor" })).toHaveCount(1);
        await expect(rows.first().getByText(/Going|Maybe|Not going/)).toBeVisible();
      } finally {
        await guest.context.close();
      }
    } finally {
      await deleteTrip(page, trip.id, trip.name);
    }
  });

  test("TC-D02 your own row is marked and editable", async ({ page }) => {
    const trip = await createTrip(page, "Own row");

    try {
      await page.goto(`/trips/${trip.id}/members`);
      await expect(
        page.locator(MEMBER_ROW).getByText("you", { exact: true }),
      ).toHaveCount(1);
      await expect(page.getByLabel("Your attendance")).toBeVisible();
    } finally {
      await deleteTrip(page, trip.id, trip.name);
    }
  });

  test("TC-D03 the organizer cannot act on their own row", async ({ page }) => {
    const trip = await createTrip(page, "Own row guard");

    try {
      await page.goto(`/trips/${trip.id}/members`);

      // The organizer is alone here, so any manage control on screen would be
      // their own. The server-side twin of this rule is TC-E06, which posts
      // the role change directly rather than trusting the button's absence.
      await expect(page.getByRole("button", { name: /^Manage / })).toHaveCount(0);
    } finally {
      await deleteTrip(page, trip.id, trip.name);
    }
  });

  test("TC-D04 generate an invite link for a role", async ({ page }) => {
    const trip = await createTrip(page, "Invite link");

    try {
      const token = await createInviteLink(page, trip.id, "editor");
      expect(token).toMatch(/^[0-9a-f-]{36}$/);
      await createInviteLink(page, trip.id, "viewer");

      // Two links, two distinct tokens. Comparing the return values would not
      // prove it: the panel does not promise newest-last, so both calls can
      // resolve to the same row. Read what is actually on screen.
      const rows = page.locator(INVITE_ROW);
      await expect(rows).toHaveCount(2);

      const printed = await page
        .getByText(/^\/join\/[0-9a-f-]{36}$/)
        .allInnerTexts();
      expect(new Set(printed).size).toBe(2);
    } finally {
      await deleteTrip(page, trip.id, trip.name);
    }
  });

  test.fixme("TC-D05 invite expiry is shown and enforced", async () => {
    // createInvite() accepts expiresInDays (app/actions/invites.ts:46) but the
    // invite panel renders no control for it, so an expiring link cannot be
    // made through the UI at all. Built, not wired — not a test to fake green.
  });

  test("TC-D06 a signed-out invite open bounces through login and joins", async ({
    page,
    browser,
  }) => {
    test.slow();
    test.skip(!second, "Needs E2E_VIEWER_EMAIL / E2E_VIEWER_PASSWORD.");
    const trip = await createTrip(page, "Signed-out join");

    try {
      const token = await createInviteLink(page, trip.id, "viewer");

      // An explicitly empty storageState, not an omitted one. Inside a describe
      // that calls test.use({ storageState }), `browser.newContext()` inherits
      // it — which is also why baseURL works here — so an omitted option leaves
      // this "guest" signed in as the organizer, the invite reads as
      // already-a-member, and the redirect under test never happens.
      const context = await browser.newContext({
        storageState: { cookies: [], origins: [] },
      });
      const guest = await context.newPage();
      try {
        await guest.goto(`/join/${token}`);
        await expect(guest).toHaveURL(
          new RegExp(`/login\\?next=${encodeURIComponent(`/join/${token}`)}`),
        );

        await guest.getByLabel("Email").fill(second!.email);
        await guest.getByLabel("Password").fill(second!.password);
        await guest.getByRole("button", { name: "Sign in" }).click();

        await expect(guest).toHaveURL(new RegExp(`/join/${token}`), {
          timeout: 20_000,
        });
        await guest.getByRole("button", { name: /join|accept/i }).click();
        await guest.waitForURL(new RegExp(`/trips/${trip.id}`), {
          timeout: 20_000,
        });
      } finally {
        await context.close();
      }
    } finally {
      await deleteTrip(page, trip.id, trip.name);
    }
  });

  test("TC-D07 a revoked invite is refused", async ({ page, browser }) => {
    test.slow();
    const trip = await createTrip(page, "Revoked invite");

    try {
      const token = await createInviteLink(page, trip.id, "editor");
      await page.getByRole("button", { name: "Revoke" }).last().click();
      await expect(page.locator(INVITE_ROW).getByText("Revoked")).toHaveCount(1);

      const context = await browser.newContext({
        storageState: STORAGE_STATE.viewer,
      });
      const guest = await context.newPage();
      try {
        await guest.goto(`/join/${token}`);
        await expect(guest.getByText("This invite was revoked")).toBeVisible();
        await expect(
          guest.getByRole("button", { name: /join|accept/i }),
        ).toHaveCount(0);
      } finally {
        await context.close();
      }
    } finally {
      await deleteTrip(page, trip.id, trip.name);
    }
  });

  test.fixme("TC-D08 an expired invite is refused", async () => {
    // Same blocker as TC-D05: with no expiry control in the panel, the only way
    // to reach an expired invite is to write expires_at by SQL. The fixtures
    // deliberately never seed rows directly (see fixtures.ts), so this stays
    // declared and Blocked rather than quietly reaching past the UI.
  });

  test("TC-D09 an existing member reopening a link is a no-op", async ({
    page,
    browser,
  }) => {
    test.slow();
    test.skip(!second, "Needs E2E_VIEWER_EMAIL / E2E_VIEWER_PASSWORD.");
    const trip = await createTrip(page, "Reopen link");

    try {
      const token = await createInviteLink(page, trip.id, "editor");

      const context = await browser.newContext({
        storageState: STORAGE_STATE.viewer,
      });
      const guest = await context.newPage();
      try {
        await guest.goto(`/join/${token}`);
        await guest.getByRole("button", { name: /join|accept/i }).click();
        await guest.waitForURL(new RegExp(`/trips/${trip.id}`), {
          timeout: 20_000,
        });

        await guest.goto(`/join/${token}`);
        await expect(guest.getByText(/already on this trip/i)).toBeVisible();

        // The real risk is a duplicate membership row, which the roster is the
        // cheapest place to see. UNIQUE(trip_id, user_id) should stop it, but
        // the assertion is about what the group sees, not the constraint.
        await page.goto(`/trips/${trip.id}/members`);
        await expect(page.locator(MEMBER_ROW)).toHaveCount(2);
      } finally {
        await context.close();
      }
    } finally {
      await deleteTrip(page, trip.id, trip.name);
    }
  });

  test("TC-D10 revoking a link keeps the row", async ({ page }) => {
    const trip = await createTrip(page, "Revoke keeps row");

    try {
      await createInviteLink(page, trip.id, "editor");
      const rows = page.locator(INVITE_ROW);
      await expect(rows).toHaveCount(1);

      await page.getByRole("button", { name: "Revoke" }).last().click();
      await expect(rows.getByText("Revoked")).toHaveCount(1);

      // Revoking is not deleting: the row stays so the organizer can see that
      // a link existed and was killed, rather than wondering if they imagined
      // creating one.
      await expect(rows).toHaveCount(1);
    } finally {
      await deleteTrip(page, trip.id, trip.name);
    }
  });

  test("TC-D11 the organizer changes a role", async ({ page, browser }) => {
    test.slow();
    test.skip(!second, "Needs E2E_VIEWER_EMAIL / E2E_VIEWER_PASSWORD.");
    const trip = await createTrip(page, "Role change");

    try {
      const guest = await joinAs(browser, page, trip.id, "editor");
      try {
        await guest.page.goto(`/trips/${trip.id}/timeline`);
        await expect(
          guest.page.getByRole("button", { name: /Add (the first thing|to this day)/ }).first(),
        ).toBeVisible();

        await page.goto(`/trips/${trip.id}/members`);
        await page.getByRole("button", { name: /^Manage / }).click();
        await page.getByRole("menuitem", { name: "Viewer" }).click();
        await expect(
          page.locator(MEMBER_ROW).filter({ hasText: "Viewer" }),
        ).toHaveCount(1);

        // The badge changing is the easy half. What the row actually promises
        // is that the demoted member loses the controls, which only shows on
        // their next load.
        await guest.page.reload();
        await expect(
          guest.page.getByRole("button", { name: /Add (the first thing|to this day)/ }),
        ).toHaveCount(0);
      } finally {
        await guest.context.close();
      }
    } finally {
      await deleteTrip(page, trip.id, trip.name);
    }
  });

  test("TC-D12 the organizer removes a member", async ({ page, browser }) => {
    test.slow();
    test.skip(!second, "Needs E2E_VIEWER_EMAIL / E2E_VIEWER_PASSWORD.");
    const trip = await createTrip(page, "Remove member");

    try {
      const guest = await joinAs(browser, page, trip.id, "editor");
      try {
        await page.goto(`/trips/${trip.id}/members`);
        await page.getByRole("button", { name: /^Manage / }).click();
        await page.getByRole("menuitem", { name: "Remove" }).click();
        await page.getByRole("button", { name: "Remove" }).last().click();
        await expect(page.locator(MEMBER_ROW)).toHaveCount(1);

        // Removed means removed for them too, not just tidied off the roster.
        // 404 rather than 403 is the design: a non-member and a deleted trip
        // must look identical, or the status code confirms the trip exists.
        //
        // Asserting the status, not the page copy, is deliberate. Which 404
        // renders is currently wrong — getTripContext() runs in the trip
        // *layout*, and a notFound() thrown from a layout bubbles past the
        // sibling not-found.tsx to the framework default, so the designed
        // "This trip isn't available" page never appears. That is a separate
        // defect; this row is about access being gone, and it should not turn
        // red when that page is fixed.
        const response = await guest.page.goto(`/trips/${trip.id}/timeline`);
        expect(response?.status()).toBe(404);
      } finally {
        await guest.context.close();
      }
    } finally {
      await deleteTrip(page, trip.id, trip.name);
    }
  });

  test("TC-D13 an attendance change persists and is visible to others", async ({
    page,
    browser,
  }) => {
    test.slow();
    test.skip(!second, "Needs E2E_VIEWER_EMAIL / E2E_VIEWER_PASSWORD.");
    const trip = await createTrip(page, "Attendance");

    try {
      const guest = await joinAs(browser, page, trip.id, "editor");
      try {
        await guest.page.goto(`/trips/${trip.id}/members`);
        await guest.page.getByLabel("Your attendance").selectOption("maybe");
        await expect(
          guest.page.locator(MEMBER_ROW).filter({ hasText: "Maybe" }),
        ).toHaveCount(1);

        await guest.page.reload();
        await expect(guest.page.getByLabel("Your attendance")).toHaveValue("maybe");

        // "Visible to others" is the half that matters for a group tool — a
        // value that only persists for its author tells nobody anything.
        await page.goto(`/trips/${trip.id}/members`);
        await expect(
          page.locator(MEMBER_ROW).filter({ hasText: "Maybe" }),
        ).toHaveCount(1);
      } finally {
        await guest.context.close();
      }
    } finally {
      await deleteTrip(page, trip.id, trip.name);
    }
  });

  test("TC-D14 an editor or viewer can leave the trip", async ({
    page,
    browser,
  }) => {
    test.slow();
    test.skip(!second, "Needs E2E_VIEWER_EMAIL / E2E_VIEWER_PASSWORD.");
    const trip = await createTrip(page, "Leave trip");

    try {
      const guest = await joinAs(browser, page, trip.id, "editor");
      try {
        await guest.page.goto(`/trips/${trip.id}/members`);
        await guest.page.getByRole("button", { name: "Leave this trip" }).click();
        await guest.page.getByRole("button", { name: "Leave trip" }).click();

        await guest.page.waitForURL(/\/dashboard/, { timeout: 20_000 });
        await expect(guest.page.getByText(trip.name)).toHaveCount(0);
      } finally {
        await guest.context.close();
      }
    } finally {
      await deleteTrip(page, trip.id, trip.name);
    }
  });

  test("TC-D15 the organizer cannot leave their own trip", async ({ page }) => {
    const trip = await createTrip(page, "Organizer cannot leave");

    try {
      await page.goto(`/trips/${trip.id}/members`);

      // canLeaveTrip() hides the control for the owner, so the UI half is an
      // absence. The refusal itself is real and lives in leaveTrip() —
      // "A trip always needs an organizer" — but reaching it needs a POST
      // past the missing button, which is suite E's job, not this one's.
      await expect(
        page.getByRole("button", { name: "Leave this trip" }),
      ).toHaveCount(0);
    } finally {
      await deleteTrip(page, trip.id, trip.name);
    }
  });

  test("TC-D16 the invite panel is organizer-only", async ({ page, browser }) => {
    test.slow();
    test.skip(!second, "Needs E2E_VIEWER_EMAIL / E2E_VIEWER_PASSWORD.");
    const trip = await createTrip(page, "Invite panel gate");

    try {
      const guest = await joinAs(browser, page, trip.id, "viewer");
      try {
        await guest.page.goto(`/trips/${trip.id}/members`);
        await expect(guest.page.getByText("Invite links")).toHaveCount(0);
        await expect(
          guest.page.getByRole("button", { name: "Create link" }),
        ).toHaveCount(0);
      } finally {
        await guest.context.close();
      }
    } finally {
      await deleteTrip(page, trip.id, trip.name);
    }
  });
});
