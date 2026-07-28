/**
 * Suite C — timeline (docs/05-Test-Plan.md §5).
 *
 * Every row here needs either an activity fixture or a second role, neither of
 * which exists until build steps 5–8. TC-C12 and TC-C13 are Stub in the plan
 * (the RPC and the moveActivity action are done; there is no drag client), so
 * they stay fixme until one exists — a failing drag test today would be the
 * build order working as planned, not a defect.
 */
import { test } from "@playwright/test";

import { STORAGE_STATE } from "../../playwright.config";
import { account } from "../support/env";

test.describe("timeline", () => {
  test.use({ storageState: STORAGE_STATE.owner });
  test.skip(!account("owner"), "Needs E2E_OWNER_EMAIL / E2E_OWNER_PASSWORD.");

  test.fixme("TC-C01 one rail per day, ascending, labelled", async () => {});
  test.fixme("TC-C02 a trip with null dates shows a role-aware empty state", async () => {});
  test.fixme("TC-C03 timed activities sort before untimed ones", async () => {});
  test.fixme("TC-C04 viewers see a read-only timeline", async () => {});
  test.fixme("TC-C05 add an activity with a title only", async () => {});
  test.fixme("TC-C06 add an activity with time, category and notes", async () => {});
  test.fixme("TC-C07 an empty activity title is refused", async () => {});
  test.fixme("TC-C08 an invalid time is refused", async () => {});
  test.fixme("TC-C09 a status change persists", async () => {});
  test.fixme("TC-C10 editing an activity persists", async () => {});
  test.fixme("TC-C11 deleting an activity removes it for everyone", async () => {});
  test.fixme("TC-C12 reorder activities within a day by drag", async () => {});
  test.fixme("TC-C13 drag an activity to another day", async () => {});
  test.fixme("TC-C14 place and expense links from an activity", async () => {});
});
