import { defineConfig, devices } from "@playwright/test";
import { existsSync } from "node:fs";
import { resolve } from "node:path";

/**
 * Local runs read frontend/.env.local — the same file `next dev` uses — so the
 * Supabase URL and anon key do not have to be duplicated for tests. CI has no
 * such file and supplies the same names as real environment variables.
 */
for (const file of [".env.local", ".env.test.local"]) {
  const path = resolve(__dirname, file);
  if (existsSync(path)) process.loadEnvFile(path);
}

const BASE_URL = process.env.PLAYWRIGHT_BASE_URL ?? "http://localhost:3000";

/** Where auth.setup.ts parks the signed-in cookie jar for each role. */
export const STORAGE_STATE = {
  owner: resolve(__dirname, "tests/.auth/owner.json"),
  editor: resolve(__dirname, "tests/.auth/editor.json"),
  viewer: resolve(__dirname, "tests/.auth/viewer.json"),
};

export default defineConfig({
  testDir: "./tests",
  outputDir: "./test-results",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  /**
   * Capped rather than left to default to half the cores.
   *
   * Every browser spec builds a real trip against the cloud Supabase project,
   * which is ~15 sequential round trips to Singapore, and proxy.ts verifies the
   * JWT over the network on each one. At eight workers the dev server queued
   * badly enough that assertions timed out in clusters — the same shape as
   * REG-11, and just as easy to misread as a broken selector.
   *
   * Dropped from four to three on 2026-07-29, which the note above had already
   * called the safe floor. Suite D roughly doubled the browser load — fourteen
   * more specs that each build a trip, and most of them open a second context
   * on top — and TC-C15 started failing in full runs while passing alone. The
   * symptom is an expect() timing out, not the test timeout, so test.slow()
   * does not help: it triples the test budget and leaves expect at 7.5s.
   *
   * Three to two on 2026-08-03, when suite D grew and then suite K added six
   * more browser rows.
   *
   * **Two is not a floor, and lowering it further does not help.** Full runs
   * were losing exactly one row each time, never the same one twice, every one
   * green when run alone — the classic overload shape. Dropping to one worker
   * was tried and made it *worse*: nine minutes instead of four, and two
   * failures instead of one. The cause was never contention. `addActivity` and
   * friends clicked a dialog trigger straight after a navigation, and a click
   * on a not-yet-hydrated client component is perfectly actionable, lands, and
   * does nothing — so the spec waited out its whole timeout on a field that was
   * never going to appear. Slower runs made hydration later, not sooner.
   *
   * `openDialog` in tests/support/fixtures.ts is the actual fix. Left at two
   * because that is a real throughput ceiling for one dev server against the
   * cloud project — but if a single row starts dying per run again, look for a
   * click that raced the page before touching this number.
   *
   * **Four locally since 2026-08-10, and the reason the ceiling moved is that
   * local runs no longer talk to Singapore.** Every number above was measured
   * against the cloud project, where one PostgREST round trip costs 120–200ms
   * and `auth.getUser()` in proxy.ts pays one on every request. Against
   * `supabase start` the same round trip is 5–9ms, so the queueing those
   * paragraphs describe simply does not build up. Measured: the full browser
   * suite at four workers, 95 passed, 0 failed, 5.4 minutes — including TC-B21,
   * which the cloud run was losing to leaked fixtures.
   *
   * **CI stays at two, because CI still runs against the cloud project.** The
   * cap is a property of where the database is, not of the specs.
   */
  workers: process.env.CI ? 2 : 4,
  /**
   * Raised from 30s on 2026-07-29. Every browser spec builds a real trip
   * against the cloud project — roughly fifteen sequential round trips to
   * Singapore before the first assertion — and the suite has grown past
   * seventy specs sharing three workers. TC-D12 started exhausting even its
   * tripled test.slow() budget, as a timeout rather than a failed assertion,
   * which is the tell that the budget is the problem and not the spec.
   */
  timeout: 45_000,
  /**
   * Raised from 7.5s on 2026-07-29, after five specs across suites B and D
   * failed in a full run and passed alone — all of them waiting on a toast or
   * a row that appears after one server action.
   *
   * Fewer workers was the wrong lever here. Locally the suite runs against
   * `next dev`, which compiles a route the first time anything asks for it, so
   * the first hit to a screen can cost seconds that have nothing to do with the
   * assertion. Dropping workers hides that by serialising; a longer expect
   * budget admits it. A genuinely wrong selector still fails, just later.
   */
  expect: { timeout: 15_000 },

  reporter: [
    ["list"],
    ["html", { outputFolder: "playwright-report", open: "never" }],
    ["json", { outputFile: "test-results/results.json" }],
    // Writes Result / Actual Result / Date Run back into the Google Sheet.
    // No-ops with a warning when its credentials are absent, so a developer
    // without the service account key still gets a normal local run.
    ["./tests/reporters/sheets-reporter.ts"],
  ],

  use: {
    baseURL: BASE_URL,
    trace: "on-first-retry",
    screenshot: "only-on-failure",
    video: "retain-on-failure",
  },

  projects: [
    // Signs in once per role and saves the storage state the others reuse.
    { name: "setup", testMatch: /auth\.setup\.ts/ },

    {
      // PostgREST and RPC checks (suite E). No browser state at all — these
      // deliberately talk to the API the way an attacker would.
      // The separator class keeps the pattern working on Windows too.
      name: "api",
      testMatch: /api[\\/].*\.spec\.ts/,
      use: { ...devices["Desktop Chrome"] },
    },
    {
      name: "chromium",
      testIgnore: /api[\\/].*\.spec\.ts/,
      dependencies: ["setup"],
      /**
       * @responsive rows belong to mobile-390 and nowhere else.
       *
       * Without this they also ran here, at 1280 px, where a bottom-bar
       * assertion is checking a bar the breakpoint has hidden — it fails, and
       * it deserves to. It went unnoticed while TC-F05 was a fixme; the moment
       * it became a real spec it failed in two projects at once for one reason.
       */
      grepInvert: /@responsive/,
      use: { ...devices["Desktop Chrome"], viewport: { width: 1280, height: 800 } },
    },
    {
      // TC-F05 asks for 390 px specifically; this is that viewport, not a
      // generic "mobile" preset, so the bottom-bar assertions stay honest.
      //
      // browserName is forced back to chromium. The iPhone 14 descriptor is
      // here for its viewport, touch and isMobile flags, but it also carries
      // defaultBrowserType: "webkit" — and webkit is not installed, because
      // setup (06-Test-Automation-Setup.md) and CI both install chromium only.
      // That went unnoticed while TC-F05 was a fixme: the project existed, ran
      // nothing, and looked fine. What these rows check is a CSS breakpoint and
      // a fixed bar, which chromium at 390 px answers honestly. Real Safari is
      // worth adding the day the suite tests something engine-specific.
      name: "mobile-390",
      testIgnore: /api[\\/].*\.spec\.ts/,
      dependencies: ["setup"],
      grep: /@responsive/,
      use: {
        ...devices["iPhone 14"],
        browserName: "chromium",
        viewport: { width: 390, height: 844 },
      },
    },
  ],

  webServer: {
    // CI tests the production build, because several rows in suite F are about
    // behaviour that only the built app has (error boundaries, no dev overlay).
    // Locally `next dev` is reused if it is already running.
    command: process.env.CI ? "npm run build && npm run start" : "npm run dev",
    url: BASE_URL,
    reuseExistingServer: !process.env.CI,
    timeout: process.env.CI ? 300_000 : 120_000,
    stdout: "ignore",
    stderr: "pipe",
  },
});
