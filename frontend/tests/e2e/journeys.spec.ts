/**
 * §9 — end-to-end scenarios.
 *
 * E2E-3 is not automatable and never will be: it is four real people planning a
 * real trip for a week without the developer intervening, and it is the Phase 1
 * exit criterion precisely because no script can stand in for it. It stays here
 * so the sheet keeps a row for it, marked Blocked rather than quietly missing.
 */
import { test } from "@playwright/test";

import { STORAGE_STATE } from "../../playwright.config";
import { account } from "../support/env";

test.describe("journeys", () => {
  test.use({ storageState: STORAGE_STATE.owner });
  test.skip(!account("owner"), "Needs E2E_OWNER_EMAIL / E2E_OWNER_PASSWORD.");

  test.fixme("E2E-1 organizer, solo", async () => {
    // Sign up -> confirm -> log in -> create -> count days -> dashboard counts
    // -> rename -> extend -> shorten -> delete. Assemble from suites A and B
    // once TC-B08..B14 are implemented rather than duplicating them here.
  });
  test.fixme("E2E-2 organizer invites a group", async () => {});
  test.fixme("E2E-4 permission walk", async () => {});
});
