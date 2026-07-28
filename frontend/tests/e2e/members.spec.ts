/**
 * Suite D — members and invitations (docs/05-Test-Plan.md §6).
 *
 * Blocked on the invite flow (F3, build step 7). Until it lands, a second role
 * only exists if its trip_members row is inserted by SQL, which is a fixture
 * this suite deliberately does not fake — a green row here would be a lie about
 * a feature nobody has built.
 */
import { test } from "@playwright/test";

import { STORAGE_STATE } from "../../playwright.config";
import { account } from "../support/env";

test.describe("members", () => {
  test.use({ storageState: STORAGE_STATE.owner });
  test.skip(!account("owner"), "Needs E2E_OWNER_EMAIL / E2E_OWNER_PASSWORD.");

  test.fixme("TC-D01 the roster lists every member with role and attendance", async () => {});
  test.fixme("TC-D02 your own row is marked and editable", async () => {});
  test.fixme("TC-D03 the organizer cannot act on their own row", async () => {});
  test.fixme("TC-D04 generate an invite link for a role", async () => {});
  test.fixme("TC-D05 invite expiry is shown and enforced", async () => {});
  test.fixme("TC-D06 a signed-out invite open bounces through login and joins", async () => {});
  test.fixme("TC-D07 a revoked invite is refused", async () => {});
  test.fixme("TC-D08 an expired invite is refused", async () => {});
  test.fixme("TC-D09 an existing member reopening a link is a no-op", async () => {});
  test.fixme("TC-D10 revoking a link keeps the row", async () => {});
  test.fixme("TC-D11 the organizer changes a role", async () => {});
  test.fixme("TC-D12 the organizer removes a member", async () => {});
  test.fixme("TC-D13 an attendance change persists and is visible to others", async () => {});
  test.fixme("TC-D14 an editor or viewer can leave the trip", async () => {});
  test.fixme("TC-D15 the organizer cannot leave their own trip", async () => {});
  test.fixme("TC-D16 the invite panel is organizer-only", async () => {});
});
