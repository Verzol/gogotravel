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
import {
  expect,
  type Browser,
  type BrowserContext,
  type Locator,
  type Page,
} from "@playwright/test";

import { STORAGE_STATE } from "../../playwright.config";
import { parseExpenseLine } from "../../lib/budget/quick-add";

export type Trip = { id: string; name: string };

/**
 * Pick an option from one of the app's dropdowns.
 *
 * This is what `selectOption` used to be. Every picker draws its own list now
 * rather than handing the job to the operating system (components/ui/select.tsx
 * says why), so there is no `<select>` for Playwright to drive: the trigger has
 * to be pressed and the option clicked.
 *
 * It takes the same argument `selectOption` did, deliberately. A bare string is
 * the option's *value*, found through the `data-value` attribute the item
 * carries for this purpose — so "editor", "no" and "__new__" keep working
 * without the specs learning what each one is labelled. `{ label }` matches the
 * words on screen, for the cases that only know the display name.
 *
 * The retry is `openDialog`'s, for `openDialog`'s reason: the trigger is a
 * client component, a click before hydration is *actionable* and does nothing,
 * and the spec would otherwise wait out its timeout on a list that never opens.
 */
export async function chooseOption(
  page: Page,
  control: Locator,
  option: string | { label: string | RegExp },
) {
  const list = page.getByRole("listbox");

  await control.click();
  try {
    await expect(list).toBeVisible({ timeout: 5_000 });
  } catch {
    await control.click();
    await expect(list).toBeVisible({ timeout: 15_000 });
  }

  const item =
    typeof option === "string"
      ? list.locator(`[data-slot="select-item"][data-value="${option}"]`)
      : list.getByRole("option", { name: option.label });

  await item.click();
  // The list closing is the only proof the click landed on an option rather
  // than the padding around one, which is silent and leaves the value unchanged.
  await expect(list).toBeHidden();
}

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
  if (currency) await chooseOption(page, page.getByLabel("Currency"), currency);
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

/**
 * `openDialog`'s twin, for a dropdown.
 *
 * Same hazard, and the one `openDialog` was written for: a click on a
 * not-yet-hydrated client component is perfectly actionable, lands, and does
 * nothing. Four specs open a menu straight after a `goto` — TC-A12, TC-D11,
 * TC-D12 and REG-03/07 — and two of them were observed failing on 2026-08-10 in
 * full runs while passing alone, each reporting the same thing: the trigger
 * clicked, and `getByRole("menuitem")` never resolved.
 *
 * **The retry cannot be a plain second click, which is where this differs from
 * `openDialog`.** A dialog trigger is not a toggle, so clicking it twice is
 * harmless. A menu trigger is: if the first click *did* open the menu and the
 * item was merely slow, a second click closes it and the wait then fails for a
 * new reason. So the menu is checked before re-clicking.
 */
export async function openMenu(
  page: Page,
  trigger: string | RegExp,
  item: string | RegExp,
) {
  const entry = page.getByRole("menuitem", { name: item });
  await page.getByRole("button", { name: trigger }).click();

  try {
    await expect(entry).toBeVisible({ timeout: 5_000 });
  } catch {
    if (!(await page.getByRole("menu").isVisible())) {
      await page.getByRole("button", { name: trigger }).click();
    }
    await expect(entry).toBeVisible({ timeout: 15_000 });
  }

  return entry;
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
    await chooseOption(page, form.getByLabel("Who paid"), {
      label: expense.payer,
    });
  }
  if (expense.category) await form.getByLabel("Category").fill(expense.category);
  if (expense.spentOn) await form.getByLabel(/^When/).fill(expense.spentOn);
  if (expense.split) {
    await chooseOption(page, form.getByLabel("Split"), expense.split);
  }
  await form.getByRole("button", { name: "Add expense" }).click();

  await expect(
    page.locator(EXPENSE_ROW).filter({ hasText: expense.description }),
  ).toHaveCount(1);
}

/**
 * The short way: pick a category, type a line, press Enter.
 *
 * This is the path the screen is built around, so most budget rows should use
 * it. `category` is the heading, not the stored value — "Uncategorised" is a
 * section on screen and a NULL in the column.
 *
 * It used to type into one of five per-section boxes, which is how the category
 * got answered without asking. The board is a chronological list now and the
 * category is a picker beside the single box; the gesture is one control wider
 * and the outcome is identical.
 */
export async function quickAdd(
  page: Page,
  category: string,
  line: string,
): Promise<void> {
  await chooseOption(page, page.getByTestId("quick-add-category"), category);

  const box = page.getByTestId("quick-add");
  await expect(box).toBeVisible();
  await box.fill(line);
  await box.press("Enter");

  // **Wait for the row, not for the box (2026-08-12).** The box used to empty
  // when the action came back, so `toHaveValue("")` was a proof that the write
  // had landed; it now empties on the keypress, so that assertion passes
  // instantly and a spec can run its next step against a board that has not
  // been revalidated yet. Watching for the card the line becomes is the same
  // guarantee, and it survives whatever the box does next. Parsed with the
  // app's own parser so the fixture and the action cannot disagree about where
  // the amount ends and the description starts.
  const { description } = parseExpenseLine(line);
  await expect(expenseCard(page, description)).toHaveCount(1);
}

/** The card for one expense, wherever it currently sits. */
export function expenseCard(page: Page, description: string) {
  return page.locator(EXPENSE_ROW).filter({ hasText: description });
}

/** The category picker on one expense's row. */
export function categoryOf(page: Page, description: string) {
  return expenseCard(page, description).getByTestId("expense-category");
}

/**
 * Open one row's detail, so the controls inside it can be driven.
 *
 * A row is the line and its three numbers; everything that qualifies it — the
 * paying side once answered, the category picker, the split, the note, the
 * estimate, the pencil and the bin — is behind the chevron since 2026-08-11.
 * The detail stays *mounted* while it is shut, so `toContainText` assertions
 * need none of this; only a `click`, a `fill` or a `chooseOption` does.
 *
 * Idempotent, and it has to be: the toggle is a toggle, so calling it on an
 * already-open row would shut it again and the next step would fail on an
 * element that is present, correct and hidden — the same trap `openMenu`
 * exists for on a dropdown trigger.
 */
export async function openRow(page: Page, description: string): Promise<void> {
  const detail = expenseCard(page, description).getByTestId("expense-detail");
  if (await detail.isVisible()) return;
  await expenseCard(page, description).getByTestId("expense-toggle").click();
  await expect(detail).toBeVisible();
}

/**
 * Put a unit price and a quantity on a row.
 *
 * The three numeric cells are always on screen now, so there is no chip to click
 * open and nothing to wait for closing again — it is two `fill`s and an Enter,
 * the same as any other pair of boxes.
 *
 * **Each cell posts both numbers**, because `setExpenseLine` reads an empty unit
 * price as "clear the rate". Filling the price first and the count second is
 * therefore the order that works: the count's write carries the price with it.
 * Reversing them would send the count against an empty price and clear it again.
 */
export async function setRate(
  page: Page,
  description: string,
  unit: string,
  quantity: string,
): Promise<void> {
  const row = expenseCard(page, description);
  await row.getByTestId("rate-unit").fill(unit);
  await row.getByTestId("rate-unit").press("Enter");
  const count = row.getByTestId("rate-quantity");
  await count.fill(quantity);
  await count.press("Enter");
}

/**
 * Price a row from its line — the spreadsheet gesture.
 *
 * It typed into the total until 2026-08-11, when the total became read-only and
 * the price became the single money input. On a row of quantity 1 the two are
 * the same number, so this still means "make this row cost `amount`", and every
 * spec that called it keeps its original intent.
 */
export async function setAmount(
  page: Page,
  description: string,
  amount: string,
): Promise<void> {
  const cell = expenseCard(page, description).getByTestId("rate-unit");
  await cell.fill(amount);
  await cell.press("Enter");
}

/**
 * Drag one cost into another category's band.
 *
 * Three things here are load-bearing, and each one cost a debugging round the
 * last time this repo drove a dnd-kit surface:
 *
 * 1. **Move past the activation distance before measuring anything.** The
 *    sensor does not consider it a drag until the pointer has travelled, and
 *    the board can reflow when the drag starts.
 * 2. **Measure the destination *after* the drag has begun**, for the same
 *    reason — a revalidation landing between measuring and moving would send
 *    the pointer to where the band used to be.
 * 3. **Wait for dnd-kit's own live region to say it is over the target before
 *    releasing.** Collision detection runs in a `requestAnimationFrame`, so a
 *    `mouse.up()` issued straight after the final `mouse.move()` can arrive
 *    before `over` has been recomputed: the release finds no droppable and the
 *    drop quietly does nothing, which looks exactly like a press that never
 *    became a drag.
 * 4. **Scroll both ends into view.** The bands stack down the page, so a page
 *    with a composer, filters and three bands can easily put the target below
 *    the fold — and `boundingBox()` happily returns a y outside the viewport,
 *    which `mouse.move()` then cannot reach. A drop that lands nowhere fails
 *    exactly like one that was never picked up.
 *
 * `category` is the band's `data-category`, which is the **folded** key —
 * lowercase and whitespace-collapsed. "Food" is `food`, and the unfiled pile is
 * `uncategorised`.
 */
export async function dragExpenseToCategory(
  page: Page,
  description: string,
  category: string,
): Promise<void> {
  const grip = expenseCard(page, description).getByTestId("expense-grip");
  const band = page.locator(
    `[data-testid="category-group"][data-category="${category}"]`,
  );

  await grip.scrollIntoViewIfNeeded();
  const from = await grip.boundingBox();
  if (!from) throw new Error(`No grip for "${description}"`);

  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  // Past the 4px activation constraint, in steps, so the sensor sees movement
  // rather than a teleport.
  await page.mouse.move(from.x + from.width / 2 + 24, from.y + from.height / 2, {
    steps: 5,
  });

  // Mid-drag on purpose: dnd-kit listens for scroll and recomputes its rects,
  // and this has to happen before the measurement below rather than before the
  // drag, or the page moves under a box that has already been read.
  await band.scrollIntoViewIfNeeded();
  const target = await band.boundingBox();
  if (!target) throw new Error(`No band for category "${category}"`);
  await page.mouse.move(target.x + target.width / 2, target.y + target.height / 2, {
    steps: 10,
  });

  // dnd-kit's own region, by id — **not** `[aria-live="assertive"]`. Next.js
  // ships a route announcer carrying exactly that attribute, so the generic
  // selector is a strict-mode violation on every page in the app: it resolves
  // to dnd-kit's region *and* `#__next-route-announcer__`, and fails as
  // "resolved to 2 elements" with nothing pointing at the real cause.
  await expect(page.locator('[id^="DndLiveRegion"]')).toContainText("is over");
  await page.mouse.up();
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
  await chooseOption(ownerPage, ownerPage.getByLabel("Role"), role);
  await chooseOption(ownerPage, ownerPage.getByLabel("Expires"), expiresInDays);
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
