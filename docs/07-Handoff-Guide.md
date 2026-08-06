# 07. Handoff guide

Written 2026-07-29, for the developer picking GoGoTravel up after Phase 1 and
for the project owner handing it over.

Phase 1 is the trip spine: accounts, trips, members, timeline, overview. It is
built and it runs.

**Phase 2 (budget and settlement) shipped on 2026-08-03** — `expenses` and
`expense_shares` exist, `/budget` is a real screen, and `lib/settlement.ts` is
no longer a stub. Phases 3 and 4 (map, group decisions) still have no schema
and no code: `places`, `votes` and `comments` do not exist and `/map` is a
Coming Soon placeholder. That is where the work starts, not something that got
missed.

`docs/GoGoTravel-Scope.csv` holds the scope by phase and is mirrored into the
Scope Google Sheet. It answers "what is in, and what state is it in" row by row,
including the arguments behind the deferred decisions.

---

## 1. Is Phase 1 closed?

Yes, and Phase 2 with it. Verified 2026-08-03:

| Check | Result |
| --- | --- |
| `npm run build` | passes (Next.js 16.2.12, TypeScript clean) |
| `npm run lint` | 0 errors, 1 warning (unused `_role`, a deliberate placeholder — `_balances` went when `lib/settlement.ts` stopped being a stub) |
| `supabase migration list --linked` | all 14 migrations applied on the cloud project: 12 for Phase 1, 2 for Phase 2 |
| Playwright suite | see §1.2 |

### 1.1 The thing that used to block the handoff — resolved

**Closed 2026-08-03.** For a while the repository did not describe the database
it was connected to: about 50 files were uncommitted and three of them were
migrations that had already been applied to the cloud. A fresh clone would have
had `activities.day_id` NOT NULL in its history and nullable in the cloud, with
nothing erroring — the schema simply lied.

That work is now merged into `origin/main` through PR #4, and
`supabase migration list --linked` shows every local migration with a remote
counterpart. Left here because the failure mode is worth recognising, not
because there is anything to do.

### 1.2 Test suite

The suite is Playwright end to end only. There is no unit runner. The full run
on 2026-08-03 was 82 of 125 passing, 0 failing, 43 skipped. The remainder are
not failures:

- Blocked on purpose: `test.fixme` rows for features that do not exist yet. A
  Stub row must never be made green (`docs/05-Test-Plan.md` §12).
- Skipped for want of fixture ids: six suite-E rows (TC-E04/E05/E06/E07/E14/E17)
  need `E2E_TRIP_ID`, `E2E_DAY_ID` and `E2E_VIEWER_MEMBER_ROW_ID`. Setting those
  four values takes the suite to roughly 88 of 125 without writing any code, and
  it is deliberately left undone (§2).

**Workers are capped at two** — four originally, three on 2026-07-29, two on
2026-08-03.

**A run that loses one spec, a different one each time, all green alone, is
probably not the worker count.** That reads as overload and usually is not.
Lowering the cap to one was tried on 2026-08-03 and made it worse: nine minutes
instead of four, two failures instead of one. The cause was a fixture clicking a
dialog trigger straight after a navigation — a click on a not-yet-hydrated
client component is perfectly actionable, lands, and does nothing, so the spec
waits out its whole timeout on a field that will never appear. A slower run
makes hydration later, not sooner. `openDialog` in `tests/support/fixtures.ts`
is the fix; route new dialog fixtures through it.

That run also caught a flake worth knowing about, because the same shape will
come back. TC-B21 asserted `expect(hero).not.toContainText("Already home")`.
The negated form waits for the hero to exist and fails when none does, and "no
hero at all" is legitimate on an account holding only past trips, which happens
whenever the other specs' fixtures are between create and delete. It now reads
`expect(hero.filter({ hasText })).toHaveCount(0)`, which is what the row
actually claims. On a shared test account, `not.toX` against a locator that may
be absent tests timing rather than behaviour.

### 1.3 Known gaps inside Phase 1

All four gaps listed here on 2026-07-29 were closed on 2026-08-03. Kept as a
record of what the answers turned out to be, because two of them were not what
the question assumed.

1. **Invite link expiry** — done. The server already accepted `expiresInDays`;
   the panel now has a Never/7/30 select. The catch was the schema: "Never"
   posts an empty string, `z.coerce.number()` makes that 0 and rejects it, and
   `.optional()` does not help because it only covers a *missing* key.
2. **Clearing an activity time** — the gap did not exist. `clear()` in
   `activity-time-chip.tsx` has always posted empty times to `setActivityTime`,
   which nulls both and answers "Time cleared." Only the spec was missing;
   TC-C21 now covers it. The Scope row saying "built not wired" was wrong.
3. **"Hasn't answered yet"** — done, as a nullable column rather than a fourth
   state (`20260803090000`). A joiner starts NULL; whoever creates the trip
   still starts 'going'. Answering is one-way. Overview's "waiting on N people"
   nudge is built on it, and Phase 2 splits must exclude an unanswered member
   rather than assume them in.
4. **The not-found boundary** — fixed, but not by the fix this list proposed.
   Moving the membership check into each page reaches the nested boundary and
   then answers **200**, because the trip layout renders and commits the
   response before the page throws. Putting a boundary one segment up at
   `app/trips/not-found.tsx` is not reached at all — a layout's `notFound()` is
   caught by the **root** boundary and nothing between. So the gate stayed in
   the layout and `not-found.tsx` moved to `app/`, where it tells the trip case
   apart by pathname. TC-B17 asserts status *and* copy now, because each was
   broken once while getting the other right.

---

## 2. What the owner provides

These access grants were all given as of 2026-07-29, listed so nothing goes
missing quietly:

- GitHub write access to `Verzol/gogotravel`.
- Supabase project member invite (Project Settings, then Team).
- `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY` (Project
  Settings, then API). Both are browser-safe, since RLS still applies.
- The Google service-account key file and the two spreadsheet IDs.
- Both Google Sheets shared with the service account's `client_email` as Editor.

One thing is still owed, and one is withheld on purpose:

- Read the four suite-E fixture ids (§1.2) out of the Supabase table editor.
  Not blocking, but six specs skip without them.
- The `service_role` key is never shared. It bypasses RLS entirely and belongs
  nowhere in this repo, in any environment, for any reason.

One decision has already been made: the new developer works against the shared
cloud project rather than their own. Standing up a second Supabase project from
`supabase/migrations/` is cleaner in theory, but schema keeps landing on the
shared database anyway, and two divergent projects would be a merge problem
nobody needs at this size. The cost is real but small, in that
both people's Playwright runs write to the same tables.
`python scripts/clean-test-trips.py` exists for exactly that and is safe to
re-run.

---

## 3. Environment setup

### 3.1 Tooling

| Tool | Version | Needed for | Note |
| --- | --- | --- | --- |
| Node | 24 | everything | `sync-scope-sheet.mjs` and `format-test-sheet.mjs` call `process.loadEnvFile()`, which needs Node 20.12 or later. CI pins 24. |
| npm | ships with Node | | Run every `npm` and `next` command from `frontend/`. There is no root `package.json`. |
| Supabase CLI | 2.x | migrations, `npm run gen:types` | Run every `supabase` command from `supabase/`. |
| Python | 3.x | `scripts/seed-test-accounts.py`, `scripts/clean-test-trips.py` | Standard library only (`urllib`, `json`). Nothing to `pip install`. |
| Playwright browsers | | the test suite | `npx playwright install chromium`, chromium only. The `mobile-390` project deliberately forces `browserName: "chromium"` because the iPhone 14 descriptor defaults to webkit, which is not installed. |

### 3.2 `frontend/.env.local`

One file, `.env.local`, inside `frontend/` rather than at the repo root. Copy
`.env.example` to it and fill it in. Everything below is read from that file;
nothing reads a shell environment variable locally.

| Variable | Required? | Source | What breaks without it |
| --- | --- | --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | yes | Supabase, Settings, API | The app does not run at all |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | yes | same page | Same |
| `E2E_OWNER_EMAIL` / `_PASSWORD` | for tests | `seed-test-accounts.py` | Most browser specs skip |
| `E2E_EDITOR_EMAIL` / `_PASSWORD` | for tests | same | TC-A12 and the role specs skip |
| `E2E_VIEWER_EMAIL` / `_PASSWORD` | for tests | same | Every role-pass spec skips |
| `E2E_TRIP_ID`, `E2E_DAY_ID`, `E2E_OWNER_USER_ID`, `E2E_VIEWER_MEMBER_ROW_ID` | optional | Supabase table editor | Six suite-E rows skip (§1.2) |
| `GOOGLE_SHEETS_ID` | optional | the Test Plan sheet's URL | Test results are not written back; the run still passes |
| `GOOGLE_SCOPE_SHEET_ID` | optional | the Scope sheet's URL | `sync-scope-sheet.mjs` refuses to run |
| `GOOGLE_SERVICE_ACCOUNT_KEY_FILE` | optional | path to the shared key JSON, e.g. `../secrets/gogotravel-sa-key.json` | Both Sheets scripts refuse to run |

A missing optional value always produces a skip with a printed warning, never a
failure. That is deliberate: someone working on the app should not have to care
about the spreadsheets.

The key file itself goes in `secrets/` at the repo root, which `.gitignore`
already covers along with `*-sa-key.json`, `*-service-account.json` and
`gcp-*.json`. Treat the file as a password, because anything shared with that
service account is readable by whoever holds it.

### 3.3 Google Sheets

There are two spreadsheets, and different things write them:

| Sheet | Env var | Written by | When |
| --- | --- | --- | --- |
| Test Plan (`docs/05-Test-Plan.md`) | `GOOGLE_SHEETS_ID` | `tests/reporters/sheets-reporter.ts` | automatically, after every Playwright run |
| Scope (`docs/GoGoTravel-Scope.csv`) | `GOOGLE_SCOPE_SHEET_ID` | `node scripts/sync-scope-sheet.mjs` | by hand, after editing the CSV |

Both authenticate the same way: the `google-auth-library` npm package reads the
service-account JSON at `GOOGLE_SERVICE_ACCOUNT_KEY_FILE` and signs a JWT. A
service account has no Drive storage of its own, so it cannot create a
spreadsheet and can only write to one a human created and shared with its
`client_email` as Editor. That sharing is already done for both sheets.

The Scope sheet is a mirror rather than a source. The script clears the tab and
rewrites it, formatting included, so editing the sheet by hand survives exactly
until the next sync. Change `docs/GoGoTravel-Scope.csv`, then run the script.
The Test Plan sheet works the other way round: the reporter merges cell by cell
and protects manual "Actual Result" notes.

On CI the credential arrives differently. `GOOGLE_SERVICE_ACCOUNT_JSON` holds
the base64 of the whole key file, because base64 survives GitHub secret storage
and shell quoting where raw JSON with an embedded private key reliably does not.
Locally, use the file path. Only CI uses the base64 form.

### 3.4 If you are not using Claude Code

The owner built this project with Claude Code, which leaves two artifacts in the
repo. Neither is required to run, build, test or deploy anything.

`.mcp.json` wires up a Google Sheets MCP server (`uvx`, plus a Python package
`mcp-google-sheets` pinned to `0.6.3` with `mcp<2`). It exists only so an AI
agent can read and edit the sheets conversationally, and it has nothing to do
with the test writeback. Without Claude Code, ignore the file entirely: you do
not need `uv` or `uvx`, and you do not need that Python package. The
`SERVICE_ACCOUNT_PATH` and `DRIVE_FOLDER_ID` variables inside it are read by the
MCP server alone, and the project's own scripts never look at them.

`CLAUDE.md` is addressed to an AI agent, but it is the honest operations notes
for this repo: the import boundary, why RLS is a backstop, the `signOut()` trap,
the worker cap. Read it as documentation whatever editor you use. If you work in
Cursor or Copilot, copying it to the filename your tool expects works fine; just
keep one of them the real file so the two do not drift apart.

Everything that actually touches Google Sheets, meaning the reporter, the Scope
sync and the formatter, is plain Node using `google-auth-library`, a normal
devDependency in `frontend/package.json`. Same credential, same behaviour, no AI
tooling involved. So the sheets work identically without Claude; only
`.mcp.json` goes inert.

One warning if you ever do wire that MCP server up: `mcp-google-sheets@latest`
is broken against `mcp` 2.0.0, which removed `mcp.server.fastmcp`. The pin in
`.mcp.json` is not decoration.

---

## 4. What the new developer does

### Day 1: get it running (30 to 45 minutes)

1. Read this file, then `CLAUDE.md`, then `docs/03-Architecture.md` §5.0 on why
   authorization is server-first with RLS as a backstop. Skip the BRD and PRD
   until you need to know why a feature exists.
2. Install the tooling in §3.1.
3. `cd frontend && npm install && cp .env.example .env.local`, fill in the two
   required values from §3.2, then `npm run dev`.
4. From `supabase/`, run `supabase migration list --linked`. Every local
   migration must have a remote counterpart. If one does not, stop and ask. Do
   not `db push` a cloud project you have just met.
5. Sign up through the UI and make a trip. Supabase cloud requires email
   confirmation despite what `config.toml` says, and it rate-limits confirmation
   emails to roughly two per hour, so budget for that.

### Day 1: prove the environment, not the app

Run the suite once before changing anything, so that a later failure is
attributable:

```bash
cd frontend
npx playwright install chromium
npm run test:e2e:api    # suite E only, fast, no browser
npm run test:e2e        # everything
```

Without test accounts in `.env.local`, account-dependent specs skip rather than
fail, which is correct behaviour and not a broken setup. To get your own
accounts, run `python ../scripts/seed-test-accounts.py` with `E2E_SEED_ALIAS`
set to your own Gmail local part. Seed at most two accounts per hour, because of
the email rate limit again; the script is re-runnable and fills in only what is
missing.

### Then, the work in the order it is worth doing

1. The four suite-E fixture ids (§1.2). No code, and it is the only thing left
   between the suite and roughly 88 of 125. Everything else on the 2026-07-29
   version of this list — the two "built but not wired" controls, the not-found
   defect, and Phase 2 itself — is done; see §1.3 and §6.
2. The deferred currency question. `trips.currency` is one currency per trip,
   and the case it does not cover is a VN group in Japan who spend JPY and
   settle in VND. Deliberately shipped ahead of the decision, and kept cheap to
   reopen: expenses carry their own currency column and integer amounts, so the
   fix is an `fx_rate` column beside them rather than a migration over money
   that has already been split. The same decision covers storing money in
   hundredths, which is wrong for VND.
3. Phase 3 (map) or Phase 4 (public share, decisions, realtime). The Scope sheet
   argues that F13 — one `url` column on an activity — buys most of the map's
   practical value for a fraction of the cost, and that F8 (public share) is
   already half-built because the schema shipped in Phase 1.

### The five rules that will bite you

These are not style preferences. Each one has already cost a debugging session,
and all five are covered in more detail in `CLAUDE.md`.

1. Only `lib/supabase/`, `lib/data/`, `lib/auth/`, `app/actions/` and `proxy.ts`
   may import the Supabase client, and a lint rule enforces it. Writes go in
   server actions, never client-side fetches.
2. Product rules go in the server action. RLS answers one blunt question, "is
   the caller a member of this trip?". When you add a table, add RLS in the same
   migration, keep it blunt, and put the nuance in the action.
3. `supabase.auth.signOut()` is global. It revokes every refresh token the
   account holds, so a sign-out spec kills every parallel session for that
   account, and the victims fail as blank pages rather than as auth errors. If
   browser specs fail in clusters but pass alone, suspect this before the
   selectors.
4. `browser.newContext()` inherits `storageState` from the enclosing
   `test.use()`. A spec that needs a signed-out visitor must say
   `{ storageState: { cookies: [], origins: [] } }` explicitly, or it silently
   runs as the signed-in user.
5. Workers are capped at 3 locally and 2 on CI. Every browser row builds a real
   trip against the cloud, and `proxy.ts` verifies the JWT over the network on
   every request. Raising the cap queues the dev server until assertions time
   out, which looks exactly like rule 3. Check the worker count first, since it
   is the cheaper explanation.

### What not to build

F10 (prep list, `trip_tasks`) and F11 (member labels, `trip_members.labels`) in
`docs/02-PRD.md` are written up as proposed, from a brainstorm on 2026-07-29.
They are arguments that have been recorded rather than specs to implement, and
neither table exists. That is why they sit at the bottom of the Scope sheet
under `Proposed`. Confirm with the owner before starting either.

---

## 5. Definition of done for a slice

So that "finished" means the same thing to both sides:

- Migration written and applied, with `supabase migration list --linked`
  agreeing, and RLS policies in the same migration.
- Rows added to `docs/GoGoTravel-Scope.csv` with a Phase, then
  `node scripts/sync-scope-sheet.mjs` run from `frontend/` to push them.
- Playwright specs written, each titled with its `TC-` id, and the matching rows
  added to `docs/05-Test-Plan.md`. A feature that does not exist yet gets a
  `test.fixme` placeholder rather than no spec at all, because an absent spec
  reports as "Not Run" and is indistinguishable from "nobody tried".
- `npm run build` and `npm run lint` clean.
- If the CSV or a doc changed, say so in the PR body. The docs are this
  project's memory rather than a formality.

---

## 6. What Phase 2 turned out to be

Built 2026-08-03, then substantially reshaped on 2026-08-05 — see §7. Two
migrations to begin with, and the second one is the interesting half.

**`20260804090000`** adds `expenses` and `expense_shares`, both with blunt
member-only RLS, plus `private.expense_trip_id` for the shares table and an
`expenses_sync_trip_id` trigger that mirrors the activities one — without it a
client could file an expense against a trip it is a member of using an
`activity_id` from a trip it is not.

**`20260804100000`** fixes how "the shares add up" is enforced, and the mistake
is worth reading before writing anything similar. It was first a check called
from inside `create_expense`, which was wrong twice:

- **It did not run.** Those RPCs are SECURITY INVOKER on purpose, so the call
  happened as `authenticated`, which has no USAGE on the `private` schema. Every
  attempt to log an expense returned `42501 permission denied for schema
  private`. The existing helpers do not hit this because they are only ever
  named inside RLS policy expressions, which are evaluated in the policy's
  context and not the caller's.
- **It bound the wrong people.** A member can write to `expense_shares` straight
  through PostgREST — TC-E17 says so by design — and never enters the RPC.

It is now a `DEFERRABLE INITIALLY DEFERRED` constraint trigger checked at
COMMIT. Deferral is what makes it expressible at all: an expense and its shares
arrive as separate statements, so any per-statement check would fire while the
row set is legitimately half-written.

Three more things that are decisions rather than details:

- **Integer hundredths everywhere.** `amount / n` in floating point is how a
  split stops summing to its total. The only division by 100 is in
  `formatCents` / `parseAmountToCents`. This is wrong for VND and is recorded
  as such — it rides with the deferred currency decision.
- **Money references `users`, not `trip_members`.** Removing someone preserves
  what they paid, so `getTripBudget` still lists them; otherwise the balances
  would not sum to zero and `calculateSettlements` would refuse them outright.
- **A form that must survive a refused submit cannot use `<form action={…}>`.**
  React resets it once the action returns, so a validation error empties what
  was typed. Controlling the fields is not enough — the reset lands after the
  state flush, and React re-syncs a controlled `<input>` afterwards but not a
  `<select>`. `expense-dialog.tsx` controls everything *and* submits by hand.

---

## 7. Why the budget screen was rebuilt two days later

The Phase 2 screen worked and was still wrong. Every expense went through a
dialog with five fields, and the owner's verdict on it was "quá mất tự nhiên và
nhiều bước" — too stilted, too many steps. Migration **`20260805090000`** is what
came out of the redesign. Read this before adding anything to `/budget`.

**The screen is one text box.** Type "Dinner 450k", press Enter, keep going.
Only a *trailing* amount is parsed, because "Ăn tối 4 người 450k" has two
numbers in it and no honest way to rank them. The preview line under the box is
load-bearing rather than decorative: "1.500" is fifteen hundred in one country
and one and a half in another, `parseAmountToCents` has to pick one, and
printing the number it picked *before* anything is saved is what makes guessing
acceptable. The dialog still exists for uneven splits and back-dating; nothing
routine needs it.

**An expense may be a draft.** `amount_cents` and `payer_id` are both nullable
now. Somebody remembers a cost before knowing the number, or knows the number
before anyone has decided who covered it — both are real states, and both were
previously impossible. The rule that keeps this from corrupting the ledger is
worth memorising:

> A draft **counts toward the total and the per-head average**, and **never
> toward a balance.** The money was really spent; there is simply nobody on the
> other side of it yet, and a share with no payer would push the trip's balances
> off zero — at which point `calculateSettlements` refuses the whole list rather
> than printing a wrong one.

That rule is written in three places and all three have to agree: `inLedger` in
`lib/budget/ledger.ts` (reads), `sharesFor` in `app/actions/expenses.ts`
(writes), and the `expense_shares_add_up` constraint trigger, which is the only
one binding on a member who writes to PostgREST directly.

**The common fund is a participant, not new arithmetic.** This is the piece that
changed the data model rather than the screen, and it came from how these trips
actually run: everyone pays into a pot, most spending comes out of it, and
somebody occasionally fronts cash that gets sorted out later. `FUND_ID` in
`lib/settlement.ts` is an id in the balance map like any other — paying in is a
Payment by you plus a Share owed by the fund; the fund buying dinner is a
Payment by the fund. Balances still sum to zero, `calculateSettlements` was not
touched, and **the end-of-trip refund needs no rule of its own**: money left in
the pot makes the fund a debtor, and "the fund pays you back 60.00" comes out of
the same greedy pass. There is no code anywhere about refunds. Keep it that way.

`paid_from` ('member' | 'fund') exists so that a NULL payer means *undecided*
and never *the fund*. Overloading NULL for both would have been free that
afternoon and unrecoverable afterwards.

**Categories are free text on the row**, not a table, and the sections you see
are a fixed starter set plus whatever the trip has already used. Inventing one
costs typing it. What this cannot do is rename, reorder or recolour a category;
promoting the column into a table later is a backfill from its own values, so
nothing is lost by having started here. There is no manual ordering inside a
section either — sorted by date, which saved a `sort_order` column and a reorder
RPC that nobody had asked for.

### Four things this cost, none of which were in the plan

1. **`lib/format.ts` was passing `undefined` as its locale everywhere**, meaning
   "use whatever this machine has" — and Node and the browser do not have the
   same one. The server rendered `US$0.00` where the client rendered `$0.00` and
   React threw a hydration mismatch. It had been latent since Phase 1 and only
   surfaced because the fund panel is the first *client* component to format
   money. TC-D05 had already paid for the same crack once. Locales are pinned
   now; `undefined` is a bug, not a default (REG-12).
2. **Two server actions in quick succession can revalidate out of order.** Each
   `revalidatePath` starts an RSC refresh and nothing guarantees they land in
   the order they were asked for, so an effect trusting "whatever arrived last"
   can write pre-drag data back over an optimistic paint — and nothing corrects
   it, because the newer payload has already been and gone. The card walks back
   to where it came from, roughly one full test run in one, silently. It reads
   exactly like worker-count overload and is not. `ExpenseBoard` now keeps a map
   of unconfirmed moves and re-applies them over any payload that disagrees.
   **`TimelineBoard` has the same shape and the same hole, still open** (REG-13).
3. **TC-B02 was passing because of litter.** Suite K's trip names had never been
   added to `scripts/clean-test-trips.py`, so failed runs piled up budget
   fixtures — and the dashboard renders its *nearest* trip as a hero rather than
   a card, so those leftovers were the only reason a card assertion had anything
   to assert. Cleaning the account for the first time made the trip under test
   the lead and the card vanished. The spec creates its own lead trip now
   (REG-14).
4. **Driving a dnd-kit drag from a test needs the frame.** Collision detection
   runs in a `requestAnimationFrame`, so a `mouse.up()` issued straight after
   the final `mouse.move()` can arrive before `over` has been recomputed: the
   release finds no droppable and the drop silently does nothing, which is
   indistinguishable from a press that never became a drag. `dragCard` waits for
   the board's own live region to announce "is over X" before letting go.
