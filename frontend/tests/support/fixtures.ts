/**
 * Trip fixtures built through the UI.
 *
 * Every helper here drives the real screens rather than seeding rows, because a
 * fixture that inserts straight into Postgres proves nothing about the actions
 * the suite is meant to be checking — and because RLS means the test would need
 * a service key to do it, which is exactly what suite E asserts we do not use.
 *
 * They are shared so the role specs and the timeline specs build their trips the
 * same way. A trip made here is disposable: pass it to deleteTrip in a finally.
 */
import { expect, type Browser, type BrowserContext, type Page } from "@playwright/test";

import { STORAGE_STATE } from "../../playwright.config";

export type Trip = { id: string; name: string };

/** The nth day rail. Each is a <section aria-labelledby="day-{id}">. */
export function rail(page: Page, index: number) {
  return page.locator('section[aria-labelledby^="day-"]').nth(index);
}

/** The trip-wide pool of ideas that have no day yet. */
export function pool(page: Page) {
  return page.locator('section[aria-labelledby="unscheduled-pool"]');
}

export const TICKET = '[data-testid="activity-ticket"]';

/**
 * A trip, landed on its own timeline. Two days unless told otherwise.
 *
 * Destination is filled because TripForm marks it required — leaving it empty
 * stops the submit in the browser, and the failure looks exactly like a create
 * that silently did nothing.
 */
export async function createTrip(
  page: Page,
  name: string,
  range: { start: string; end: string } = { start: "2026-09-01", end: "2026-09-02" },
): Promise<Trip> {
  await page.goto("/dashboard/new");
  await page.getByLabel("Trip name").fill(name);
  await page.getByLabel("Destination").fill("Palawan, Philippines");
  await page.getByLabel("Start date").fill(range.start);
  await page.getByLabel("End date").fill(range.end);
  await page.getByRole("button", { name: "Create trip" }).click();

  await expect(page).toHaveURL(/\/trips\/[0-9a-f-]{36}\/timeline/, { timeout: 20_000 });
  const id = page.url().match(/\/trips\/([0-9a-f-]{36})/)?.[1] ?? "";
  return { id, name };
}

/** Add an untimed activity to the nth day — no start time, so it is orderable. */
export async function addActivity(page: Page, dayIndex: number, title: string) {
  const day = rail(page, dayIndex);
  await day.getByRole("button", { name: /Add (the first thing|to this day)/ }).click();
  await page.getByLabel("Title").fill(title);
  await page.getByRole("button", { name: "Add activity" }).click();
  await expect(day.getByText(title)).toBeVisible();
}

/** Add an activity to the nth day with a clock time, so it lands on the rail. */
export async function addTimedActivity(
  page: Page,
  dayIndex: number,
  title: string,
  start: string,
  end?: string,
) {
  const day = rail(page, dayIndex);
  await day.getByRole("button", { name: /Add (the first thing|to this day)/ }).click();
  await page.getByLabel("Title").fill(title);
  await page.getByLabel("Starts").fill(start);
  if (end) await page.getByLabel("Ends").fill(end);
  await page.getByRole("button", { name: "Add activity" }).click();
  await expect(day.getByText(title)).toBeVisible();
}

/** Add an idea to the pool — no day, so it has nowhere on a rail to go. */
export async function addIdea(page: Page, title: string) {
  await page.getByRole("button", { name: "Add idea" }).click();
  await page.getByLabel("Title").fill(title);
  await page.getByRole("button", { name: "Add activity" }).click();
  await expect(pool(page).getByText(title)).toBeVisible();
}

/** Best-effort cleanup so a rerun does not pile up identical trips. */
export async function deleteTrip(page: Page, tripId: string, name: string): Promise<void> {
  try {
    await page.goto(`/trips/${tripId}/settings`);
    await page.getByRole("button", { name: /delete/i }).first().click();
    await page.getByLabel(/type .*name|confirm/i).fill(name);
    await page.getByRole("button", { name: /delete/i }).last().click();
    await page.waitForURL(/\/dashboard/, { timeout: 10_000 });
  } catch {
    // Cleanup is a courtesy, not an assertion — never fail the test on it.
  }
}

/**
 * Put the second account on the trip in a role that is not owner.
 *
 * Roles are per trip, so one login covers both cases: the same account holds
 * "viewer" in one test and "editor" in the next. That account is deliberately
 * the *viewer* one and never the editor.
 *
 * TC-A12 signs the editor out, and signOut() revokes every refresh token that
 * account holds — so borrowing the editor session here made these specs hang on
 * a login redirect whenever they overlapped it, while passing alone. That is
 * REG-11, and the note in CLAUDE.md called it before this did.
 *
 * Returns a context signed in as that account, already on the trip. The caller
 * closes it.
 */
export async function createInviteLink(
  ownerPage: Page,
  tripId: string,
  role: "editor" | "viewer",
  /** "" is the panel's "Never" option, which is also its default. */
  expiresInDays: "" | "7" | "30" = "",
): Promise<string> {
  await ownerPage.goto(`/trips/${tripId}/members`);
  await ownerPage.getByLabel("Role").selectOption(role);
  await ownerPage.getByLabel("Expires").selectOption(expiresInDays);
  await ownerPage.getByRole("button", { name: "Create link" }).click();

  // The panel prints the path rather than a full URL, and prints the newest
  // link first is not guaranteed — match on the token shape instead.
  const link = ownerPage.getByText(/^\/join\/[0-9a-f-]{36}$/).last();
  await expect(link).toBeVisible();
  return (await link.innerText()).replace("/join/", "").trim();
}

export async function joinAs(
  browser: Browser,
  ownerPage: Page,
  tripId: string,
  role: "editor" | "viewer",
): Promise<{ context: BrowserContext; page: Page }> {
  const token = await createInviteLink(ownerPage, tripId, role);

  const context = await browser.newContext({ storageState: STORAGE_STATE.viewer });
  const page = await context.newPage();
  await page.goto(`/join/${token}`);
  await page.getByRole("button", { name: /join|accept/i }).click();
  await page.waitForURL(new RegExp(`/trips/${tripId}`), { timeout: 20_000 });

  return { context, page };
}
