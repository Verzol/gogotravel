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
  workers: process.env.CI ? 2 : undefined,
  timeout: 30_000,
  expect: { timeout: 7_500 },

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
      use: { ...devices["Desktop Chrome"], viewport: { width: 1280, height: 800 } },
    },
    {
      // TC-F05 asks for 390 px specifically; this is that viewport, not a
      // generic "mobile" preset, so the bottom-bar assertions stay honest.
      name: "mobile-390",
      testIgnore: /api[\\/].*\.spec\.ts/,
      dependencies: ["setup"],
      grep: /@responsive/,
      use: { ...devices["iPhone 14"], viewport: { width: 390, height: 844 } },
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
