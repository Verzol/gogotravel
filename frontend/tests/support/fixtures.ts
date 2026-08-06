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
  /**
   * Only worth passing for a row that is about the currency itself — the bank
   * QR, for instance, which VietQR only speaks in VND. Everything else should
   * leave it alone so amounts read the same across the suite.
   */
  currency?: string,
): Promise<Trip> {
  await page.goto("/dashboard/new");
  await page.getByLabel("Trip name").fill(name);
  await page.getByLabel("Destination").fill("Palawan, Philippines");
  await page.getByLabel("Start date").fill(range.start);
  await page.getByLabel("End date").fill(range.end);
  if (currency) await page.getByLabel("Currency").selectOption(currency);
  await page.getByRole("button", { name: "Create trip" }).click();

  await expect(page).toHaveURL(/\/trips\/[0-9a-f-]{36}\/timeline/, { timeout: 20_000 });
  const id = page.url().match(/\/trips\/([0-9a-f-]{36})/)?.[1] ?? "";
  return { id, name };
}

/** Add an untimed activity to the nth day — no start time, so it is orderable. */
export async function addActivity(page: Page, dayIndex: number, title: string) {
  const day = rail(page, dayIndex);
  await openDialogIn(day, page, /Add (the first thing|to this day)/, "Title");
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
  await openDialogIn(day, page, /Add (the first thing|to this day)/, "Title");
  await page.getByLabel("Title").fill(title);
  await page.getByLabel("Starts").fill(start);
  if (end) await page.getByLabel("Ends").fill(end);
  await page.getByRole("button", { name: "Add activity" }).click();
  await expect(day.getByText(title)).toBeVisible();
}

/** Add an idea to the pool — no day, so it has nowhere on a rail to go. */
export async function addIdea(page: Page, title: string) {
  await openDialog(page, "Add idea", "Title");
  await page.getByLabel("Title").fill(title);
  await page.getByRole("button", { name: "Add activity" }).click();
  await expect(pool(page).getByText(title)).toBeVisible();
}

export const EXPENSE_ROW = '[data-testid="expense-row"]';

/** The open dialog, for fields whose labels also exist on the page behind it. */
export function dialog(page: Page) {
  return page.getByRole("dialog");
}

/**
 * Click a dialog trigger, and make sure the dialog actually opened.
 *
 * A dialog trigger is a client component, so it does nothing at all until the
 * page has hydrated — and a click on a not-yet-hydrated button is *actionable*
 * as far as Playwright is concerned, so it lands, does nothing, and the spec
 * then waits out its whole timeout on a field that never appeared. Rare
 * locally, routine when the dev server is under two workers' worth of load.
 *
 * One retry rather than a fixed wait: the second click is the cheap fix, and
 * sleeping long enough to be safe would cost every run that did not need it.
 */
export async function openDialog(
  page: Page,
  trigger: string | RegExp,
  firstField: string,
) {
  await openDialogIn(page, page, trigger, firstField);
}

/** The same, when the trigger lives inside one day rail rather than the page. */
export async function openDialogIn(
  scope: Pick<Page, "getByRole">,
  page: Page,
  trigger: string | RegExp,
  firstField: string,
) {
  const field = page.getByLabel(firstField);
  await scope.getByRole("button", { name: trigger }).click();

  try {
    await expect(field).toBeVisible({ timeout: 5_000 });
  } catch {
    await scope.getByRole("button", { name: trigger }).click();
    await expect(field).toBeVisible({ timeout: 15_000 });
  }
}

/**
 * Log an expense through the budget screen's dialog — the long way round.
 *
 * `payer` is a display name because that is what the select shows; the ids are
 * not on the page and looking them up would mean reading the database, which
 * these fixtures deliberately never do. Leaving it out keeps the default, which
 * is whoever is driving the browser.
 */
export async function addExpense(
  page: Page,
  tripId: string,
  expense: {
    description: string;
    amount?: string;
    payer?: string;
    category?: string;
    /** Back-dating, for the rows that are about *when* money was spent. */
    spentOn?: string;
    split?: "equal" | "subset" | "custom";
  },
) {
  await page.goto(`/trips/${tripId}/budget`);
  await openDialog(page, "Add an expense", "What for");

  // Scoped to the dialog. The fund panel behind it has an "Amount" field of its
  // own, so an unscoped getByLabel(/^Amount/) is a strict-mode violation rather
  // than a wrong element — it fails loudly, but it fails everywhere at once.
  const form = dialog(page);
  await form.getByLabel("What for").fill(expense.description);
  if (expense.amount) await form.getByLabel(/^Amount/).fill(expense.amount);
  if (expense.payer) {
    await form.getByLabel("Who paid").selectOption({ label: expense.payer });
  }
  if (expense.category) await form.getByLabel("Category").fill(expense.category);
  if (expense.spentOn) await form.getByLabel(/^When/).fill(expense.spentOn);
  if (expense.split) {
    await form.getByLabel("Split").selectOption(expense.split);
  }
  await form.getByRole("button", { name: "Add expense" }).click();

  await expect(
    page.locator(EXPENSE_ROW).filter({ hasText: expense.description }),
  ).toHaveCount(1);
}

/**
 * The short way: type a line into a category's box and press Enter.
 *
 * This is the path the screen is built around, so most budget rows should use
 * it. `section` is the heading, not the stored value — "Uncategorised" is a
 * section on screen and a NULL in the column.
 */
export async function quickAdd(
  page: Page,
  section: string,
  line: string,
): Promise<void> {
  const box = page.getByLabel(`Add an expense to ${section}`);
  await expect(box).toBeVisible();
  await box.fill(line);
  await box.press("Enter");
  await expect(box).toHaveValue("");
}

/** The card for one expense, wherever it currently sits. */
export function expenseCard(page: Page, description: string) {
  return page.locator(EXPENSE_ROW).filter({ hasText: description });
}

/** The section a card is currently filed under, by its heading. */
export function section(page: Page, name: string) {
  return page.locator(`[data-testid="category-section"][data-category="${name}"]`);
}

/** Put money into the trip's common fund. */
export async function addToFund(
  page: Page,
  tripId: string,
  amount: string,
): Promise<void> {
  await page.goto(`/trips/${tripId}/budget`);
  await page.getByLabel("Amount", { exact: true }).fill(amount);
  await page.getByRole("button", { name: "Add to fund" }).click();
  await expect(page.locator('[data-testid="contribution-row"]').first()).toBeVisible();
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
