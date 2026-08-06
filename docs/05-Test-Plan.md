# Test Plan

### GoGoTravel — Test Cases, End-to-End Scenarios & Verification Sheet

|                        |                                                                        |
| ---------------------- | ---------------------------------------------------------------------- |
| **Document**     | Test Plan / Verification Sheet                                         |
| **Product**      | GoGoTravel                                                             |
| **Version**      | 0.1                                                                    |
| **Last updated** | 2026-07-29                                                             |
| **Status**       | Phase 1 in progress · 73 of 118 checks automated and passing            |
| **Related**      | 02-PRD.md (§3 acceptance criteria, §4 phase order, §7 definition of done) · 03-Architecture.md (§4.4 schema phasing, §10 use case map) · 06-Test-Automation-Setup.md (Playwright + the Google Sheet) |

> **What this doc is:** every check worth running against Phase 1, with a status column that doubles as the record of what is actually built. See the legend below before reading a status. **Ready** means "worth running", not "passing".
>
> **Where results now live:** this file is the *catalogue*. The **run record** is the Google Sheet generated from it, which `npm run test:e2e` writes to automatically (see 06-Test-Automation-Setup.md). Update the Status column here when a row's *code* changes; the sheet's Result column tracks each *run* and needs no hand-editing.

---

## 1. How to read this

The two columns answer different questions. **Status** in this document says whether the code is wired. **Result** in the sheet says whether the last run passed. Do not conflate them: a Stub row with no Result is expected, and a Ready row is still not a passing row.

| Status | Meaning |
|---|---|
| **Verified** | Actually executed and observed to pass. Rows marked *automated* are re-checked on every run and cannot silently rot. |
| **Ready** | The code is wired to Postgres, so the test is worth running — **not** a claim that it passes. |
| **Stub** | UI and validation exist, the feature behind them does not. Only drag-and-drop is left in this state. |
| **Deferred** | Phase 2–4. No schema, no code. |

The sheet's Result column uses a separate vocabulary, written by the Playwright reporter:

| Result | Meaning |
|---|---|
| **Pass** / **Fail** | The spec ran and did (or did not) hold. |
| **Blocked** | A `test.fixme()` placeholder — the feature is not built. Distinct from Skipped on purpose. |
| **Skipped** | A condition in the spec skipped it: a missing fixture, id or credential. |
| **Not Run** | No spec claims that ID at all. Only **E2E-3** should ever sit here. |

> **2026-07-28 — the suite runs and writes its own results.** Specs exist for 105 rows, keyed to the IDs below, and a run updates the sheet with no manual step. 31 checks pass, 66 are Blocked behind unbuilt features, and 7 Skip for missing fixtures. Suites C and D are entirely unbuilt, so the passing rows sit in A, B, E and the regression list.
>
> Two things turned up on the way. `signOut()` runs at global scope, so a sign-out test running in parallel destroys every other session for that user (REG-11). And TC-B01's five-day count, which this document had flagged as never having been counted by anyone, is now counted on every run and holds.

> **2026-07-27 — writes to Postgres work.** Creating a trip was blocked for a full session by two separate defects, both fixed (REG-07, REG-09). A trip has since been created, opened, and deleted with its days and members cascading correctly.
>
> RLS was reduced to membership scoping in `20260727190000` (03-Architecture.md §5.0). When testing permissions, know which layer you are testing; see the note at the top of §7.

`lib/mock/fixtures.ts` has been deleted, so every read now hits Postgres and a page showing invented data is no longer a possible explanation for anything.

Two rules for reporting:

1. A **Stub** row failing is not a bug. It is the build order working as planned (02-PRD.md §4).
2. Anything that leaks *raw Postgres or Supabase error text* into the UI is a bug regardless of row status. Every user-facing failure must be a plain sentence (PRD §6).

---

## 2. Environment and preconditions

| Item | Value |
|---|---|
| App | `cd frontend && npm run dev` → http://localhost:3000 |
| Database | Supabase cloud project `gogotravel`. Check what is applied with `supabase migration list --linked` from `supabase/` rather than trusting a count written here |
| Env | `frontend/.env.local` with `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY` |
| Browsers | Chrome desktop + one real phone or device emulation at 390 px |

**Browsers.** `npx playwright install chromium` is the whole install. The `mobile-390` project uses the iPhone 14 device descriptor for its viewport, touch and `isMobile` flags but **forces `browserName` back to chromium** — the descriptor's own default is webkit, which is not installed and which CI does not install either. What TC-F05 checks is a CSS breakpoint and a fixed bar, and chromium at 390 px answers that honestly. Real Safari is worth adding the day something engine-specific is under test.

**`@responsive` rows run only in `mobile-390`.** The `chromium` project carries a matching `grepInvert`, because a bottom-bar assertion at 1280 px is checking a bar the breakpoint has hidden.

**Accounts needed.** The cloud project has email confirmation **on** (`mailer_autoconfirm: false`), so `signUp` returns no session and the account must be confirmed from the inbox before first login. Run `python scripts/seed-test-accounts.py`, which creates all three, generates a password for each, and writes them into `frontend/.env.local`.

| Role | Address | Display name | State |
|---|---|---|---|
| **owner** | `…+gogo-owner@gmail.com` | Mai Nguyen | Confirmed — the initials "MN" are the fixture TC-A05 wants |
| **editor** | `…+gogo-editor@gmail.com` | Linh Tran | Recreated and confirmed 2026-07-29. Carries TC-A12, see below |
| **viewer** | `…+gogo-viewer@gmail.com` | Binh Pham | Confirmed. This is the second account every role spec uses (`joinAs`), never the editor |

Three things about these accounts are easy to get wrong:

- Use Gmail `+tag` aliases rather than `@example.com`. `example.com` is a reserved domain that accepts no mail, so with confirmation on, such an account can never be activated. Every `+tag` lands in the one inbox.
- Supabase rate-limits confirmation emails to roughly two per hour on the free tier. Seeding three accounts in one pass fails the third with `email rate limit exceeded`, which looks like a bug and is not. Wait and re-run; the script fills in only what is missing.
- The sign-out test runs as the editor on purpose. `supabase.auth.signOut()` defaults to global scope and revokes every refresh token the user holds, so running it as the owner destroys the session of every owner test running in parallel. That surfaces as empty pages and missing menus rather than as an auth error. See REG-11.

Fixture ids in `.env.local` (`E2E_TRIP_ID`, `E2E_DAY_ID`, `E2E_OWNER_USER_ID`, `E2E_VIEWER_MEMBER_ROW_ID`) let the §7 rows aim at real rows. Without them those specs Skip rather than fail. **They are unset today**, which is the only thing keeping TC-E04, E05, E06, E07, E14 and E17 from running — having all three logins is necessary but not sufficient, and it is easy to read a Skip there as an account problem when it is not.

**Getting a JWT for the API-level tests in §7:**

```bash
curl -s -X POST "$SUPABASE_URL/auth/v1/token?grant_type=password" \
  -H "apikey: $ANON_KEY" -H "Content-Type: application/json" \
  -d '{"email":"you+gogo-owner@gmail.com","password":"..."}' | jq -r .access_token
```

Pass it as `-H "Authorization: Bearer $TOKEN"` alongside `-H "apikey: $ANON_KEY"`.

---

## 3. A — Accounts and session (F1)

| ID | AC / UC | Precondition | Steps | Expected | Status |
|---|---|---|---|---|---|
| TC-A01 | AC1 · UC-01 | Signed out | Sign up with a new email, name, password ≥ 6 chars | Stays on the page with a "confirm your email" message; no session is created | Ready |
| TC-A02 | AC1 | An account exists | Sign up again with the same email | "That email already has an account. Sign in instead." on the email field | Ready |
| TC-A03 | AC1 | — | Sign up with a 3-character password | Field error "Use at least 6 characters."; no request reaches Supabase | **Verified** (automated, passing 2026-07-28) |
| TC-A04 | AC1 | — | Sign up with `not-an-email` | Field error "Enter a valid email address." | **Verified** (automated, passing 2026-07-28) |
| TC-A05 | AC4 · UC-01 | — | Sign up with display name "Mai Nguyen", confirm, log in | The header avatar shows initials "MN"; the name appears in the user menu | Ready |
| TC-A06 | AC2 · UC-02 | Confirmed account | Log in with correct credentials | Lands on `/dashboard` | **Verified** (automated, passing 2026-07-28) |
| TC-A07 | AC2 | Confirmed account | Log in with a wrong password | Exactly "That email and password don't match." — **must not** reveal which half was wrong | **Verified** (automated, passing 2026-07-28) |
| TC-A08 | AC2 | Unconfirmed account | Log in | The message names the confirmation step, not the generic one | Ready |
| TC-A09 | AC3 · UC-02 | Signed out | Open `/dashboard` | Redirected to `/login?next=/dashboard`; after login lands on `/dashboard`, not the default | **Verified** (automated, passing 2026-07-28) |
| TC-A10 | AC3 | Signed out | Open `/trips/<id>/timeline?tab=x` | `next` preserves the **query string**, and login returns to the full URL | **Verified** (automated, passing 2026-07-28) |
| TC-A11 | AC3 | Signed in | Open `/login` | Redirected to `/dashboard` — no reason to see it | **Verified** (automated, passing 2026-07-28) |
| TC-A12 | AC3 | Signed in | User menu → Sign out | The menu opens without a console error, then back on `/login`; pressing Back does not restore a session | **Verified** (automated, passing 2026-07-28) |
| TC-A13 | security | Signed out | Open `/login?next=https://example.com` and log in | Lands on `/dashboard`. An absolute URL must never be honoured (`safeRedirect`) | **Verified** (automated, passing 2026-07-28) |
| TC-A14 | security | Signed out | Open `/login?next=//example.com` and log in | Same — protocol-relative URLs are rejected too | **Verified** (automated, passing 2026-07-28) |

---

## 4. B — Trips (F2)

| ID | AC / UC | Precondition | Steps | Expected | Status |
|---|---|---|---|---|---|
| TC-B01 | AC1 · UC-04 | Signed in | Create "Lisbon" / Lisbon, Portugal / 14–18 Aug 2026 / EUR | Lands on the trip's timeline; **5 days**, in date order, one per date | **Verified** (automated, passing 2026-07-28) |
| TC-B02 | AC2 · UC-03 | TC-B01 | Go to `/dashboard` | The trip card shows the date range, destination, `1 member`, `5 days`, and the Organizer badge | Ready |
| TC-B03 | AC6 · UC-04 | — | Set end date earlier than start | The submit button is disabled and the field explains why; posting anyway is refused server-side | **Verified** (automated, passing 2026-07-28) |
| TC-B04 | AC1 | — | Create a trip spanning 2 years | "A trip can't be longer than a year." No rows written | Ready |
| TC-B05 | AC1 | — | Submit with an empty name | Field error; nothing created | **Verified** (automated, passing 2026-07-28) |
| TC-B06 | AC1 | — | Create with currency JPY | The trip stores JPY; Settings shows JPY selected on reload | Ready |
| TC-B07 | AC1 | — | Create with a description, reopen Settings | The description round-trips into the textarea | Ready |
| TC-B08 | AC3 · UC-05 | Owner | Settings → rename and change destination → Save | Toast; the trip header and the dashboard card both show the new values | Ready |
| TC-B09 | AC5 · UC-05 | Trip 14–18 Aug | Settings → change end date to 20 Aug | Two new empty days appear at the end; the existing five keep their content | Ready |
| TC-B10 | AC5 | Trip with a trailing **empty** day | Shorten the range by one day | Saves immediately, no confirmation asked — an empty day is not worth a dialog | Ready |
| TC-B11 | AC5 | A day in range holds an activity (insert by SQL — activity actions are still Stub) | Shorten the range so that day falls outside | Save is **refused**; a red panel names the day and activity counts; nothing is deleted yet | Ready |
| TC-B12 | AC5 | Continue TC-B11 | Press "Save anyway" | The day and its activities are deleted; the trip saves | Ready |
| TC-B13 | AC3 · UC-06 | Owner | Settings → Delete → type a wrong name | Refused: "That name doesn't match, so nothing was deleted." | Ready |
| TC-B14 | AC3 | Owner | Type the exact name → Delete | Toast, redirected to `/dashboard`, the trip is gone | **Verified** |
| TC-B15 | AC3 | After TC-B14 | Query the database | The trip's `days`, `activities` and `trip_members` rows are all gone (FK cascade) | **Verified** — days and members both read 0 afterwards |
| TC-B16 | §2 roles | Editor or viewer | Open `/trips/<id>/settings` directly | **404**, not a 403 — the page must not confirm it exists | Ready |
| TC-B17 | security | Signed in as a non-member | Open `/trips/<someone-elses-id>/timeline` | 404. Denial and non-existence look identical | **Verified** (automated, passing 2026-07-28) |
| TC-B18 | AC4 | — | Dashboard card | Days and members are computed and correct; **total budget is Phase 2** and absent by design | Ready |
| TC-B19 | robustness | — | Open `/trips/not-a-uuid/timeline` | 404, no unhandled error page | **Verified** (automated, passing 2026-07-28) |
| TC-B20 | F12 AC8 · UC-38 | A trip starting in a few days | Open the dashboard | It leads in the hero slot with an exact countdown ("In 5 days") | **Verified** (automated, passing 2026-07-29) |
| TC-B21 | F12 AC8 · UC-38 | A trip whose end date has passed | Open the dashboard | It is inside the collapsed past section, and is not the hero | **Verified** (automated, passing 2026-07-29) |
| TC-B22 | F12 AC1 · UC-36 | A trip starting in a few days | Open `/trips/{id}` | Overview renders — no redirect — with the countdown and a link to the timeline | **Verified** (automated, passing 2026-07-29) |
| TC-B23 | F12 AC2, AC3 · UC-36 | A trip with one activity on the first of three days | Open `/trips/{id}` | The roster shows without navigating; progress reads 1/3 days planned | **Verified** (automated, passing 2026-07-29) |
| TC-B24 | F12 AC4 · UC-37 | An activity added by the viewer | Read the Recently list | "You added …" and "joined the trip", newest first | **Verified** (automated, passing 2026-07-29) |
| TC-B25 | F12 AC7 · UC-36 | Organizer on any trip | Check the nav, then press Invite | No Members tab; Invite lands on the members screen | **Verified** (automated, passing 2026-07-29) |

---

## 5. C — Timeline (F4)

| ID | AC / UC | Precondition | Steps | Expected | Status |
|---|---|---|---|---|---|
| TC-C01 | AC1 · UC-14 | TC-B01 | Open the timeline | One rail per day, ascending by date, each labelled with weekday and date | Ready |
| TC-C02 | AC1 | Trip with null dates (SQL only — the form requires dates) | Open the timeline | Empty state; the organizer sees a "Set the dates" link, others see the passive copy | Ready |
| TC-C03 | AC1 | Activities inserted by SQL | Open the timeline | Timed activities come first in clock order, then untimed ones by `sort_order` | Ready |
| TC-C04 | AC6 · UC-14 | Viewer on the trip | Open the timeline | The read-only banner shows; no "Add" buttons, status/edit/delete buttons, time chip or drag grips render | Ready |
| TC-C05 | AC2 · UC-15 | Editor | Add an activity with a title only | Persists, appears under the day with status `idea` | Ready |
| TC-C06 | AC2 | Editor | Add with start time, end time, category and notes | All fields persist and render; the card shows `09:00 – 11:30` | Ready |
| TC-C07 | AC2 | Editor | Submit with an empty title | Field error, nothing created | Ready (validation only) |
| TC-C08 | AC2 | Editor | Enter `25:99` as the time | Field error "Use HH:MM." | **Not reachable through the UI** — both fields are `<input type="time">`, so the browser never posts an out-of-range value. The rule still holds server-side (`timeField` in `app/actions/activities.ts`) |
| TC-C09 | AC3 · UC-17 | An activity exists | Press the Confirmed button on the card | The badge changes and survives a reload | Ready |
| TC-C10 | UC-16 | An activity exists | Press Edit, change the title | Persists; the time is not lost | Ready |
| TC-C11 | UC-16 | An activity exists | Press Remove | A confirmation names the activity; "Keep it" leaves it alone, "Remove" deletes it for everyone | Ready |
| TC-C12 | AC4 · UC-18 | Two untimed activities in a day | Drag to reorder | Order persists for every member | Ready |
| TC-C13 | AC4 · UC-18 | Two days with activities | Drag an activity to another day | Moves and renumbers | Ready |
| TC-C14 | AC5, AC7 | — | Place and expense links | — | Deferred (Phase 2/3) |
| TC-C15 | UC-15 | Editor | Add an idea with no day (`Add idea` in the pool) | Lands in "Ideas without a day", not on any rail | Ready |
| TC-C16 | UC-18 | An idea in the pool, a trip with days | Drag it onto a day | Leaves the pool, appears on that day, survives a reload | Ready |
| TC-C17 | UC-18 | An activity on a day | Drag it back into the pool | Leaves the day, appears in the pool, keeps its time | Ready |
| TC-C18 | UC-18b | An untimed activity on a day | Press its time chip | The picker opens seeded with the end of that day's latest activity | Ready |
| TC-C19 | UC-18b | The picker is open with a start time | Press a quick duration (`+2h`) | The end time fills; the card shows the range after saving | Ready |
| TC-C20 | UC-18b | Two activities whose times overlap | Set the second into the first's range | A warning names the clash; saving is still allowed (a group can split up) | Ready |
| TC-C21 | UC-18b | A timed activity | Press the chip, then "Clear time" | Both times clear and the card returns to the untimed tray | Ready. The control was wired all along — `clear()` in `activity-time-chip.tsx` posts empty times to `setActivityTime`, which nulls the pair. Only the spec was missing |

---

## 6. D — Members and invitations (F3)

| ID | AC / UC | Precondition | Steps | Expected | Status |
|---|---|---|---|---|---|
| TC-D01 | AC6 · UC-12 | Trip with 2+ members (insert by SQL) | Open Members | Every member is listed with name, role badge and attendance | Ready |
| TC-D02 | AC6 | Signed in as a member | Open Members | Your own row is marked "you" and the attendance control appears | Ready |
| TC-D03 | AC7 | Organizer | Open Members | The row-actions menu must **not** appear on your own row, and posting the form against it is refused server-side | Ready |
| TC-D04 | AC1 · UC-07 | Organizer | Generate an invite link for "editor" | A row appears with a copyable link carrying a fresh token | Ready |
| TC-D05 | AC1 | Organizer | Generate with a 7-day expiry | The link shows its expiry, and a link with no expiry shows none | Ready. The spec covers the half that can be seen today; "stops working after it" is TC-D08 |
| TC-D06 | AC2 · UC-08 | Valid link, signed out | Open the link | Bounced to login carrying the token, and after signing in the join completes | Ready |
| TC-D07 | AC3 | Revoked link | Open it | "This invite was revoked", nobody is added | Ready |
| TC-D08 | AC3 | Expired link | Open it | Says expired, nobody is added | **Stub.** The panel can now mint expiring links, but the shortest is 7 days and nothing ages one inside a run. Belongs in suite E against a seeded row: what needs proving is `withState()` and `preview_invite()` comparing `expires_at` to NOW(), not the UI |
| TC-D09 | AC3 | Existing member | Reopen a valid link | No-op; offers to open the trip. No duplicate membership row | Ready |
| TC-D10 | AC1 · UC-09 | Organizer | Revoke a link | The row shows "revoked"; the row is kept, not deleted | Ready |
| TC-D11 | AC4 · UC-10 | Organizer | Change a member editor → viewer | The badge updates; that member loses edit controls on reload | Ready |
| TC-D12 | AC4 · UC-11 | Organizer | Remove a member | Gone from the roster and loses access | Ready |
| TC-D13 | AC5 · UC-12 | Any member | Set attendance to "maybe" | Persists and is visible to others | Ready |
| TC-D14 | AC5 · UC-13 | Editor or viewer | Leave the trip | Redirected to the dashboard; the trip is gone from the list | Ready |
| TC-D15 | AC5 note 2 | Organizer | Attempt to leave | Refused: "A trip always needs an organizer. Delete the trip in Settings instead." | Ready (the refusal path is real) |
| TC-D16 | AC1 | Organizer | Invite panel visibility | Editors and viewers never see the invite panel | Ready |
| TC-D17 | AC5 · UC-12 · UC-36 | A trip someone has just joined | Read the roster and Overview, then answer | The new member reads "Hasn't answered" and Overview says "Waiting on 1 person"; answering — including "not going" — clears the nudge | Ready. Added 2026-08-03 with the nullable-attendance migration. Before it, joining wrote `'going'` and there was nobody to be waiting on |

---

## 7. E — Roles and server-side enforcement (PRD §7 check 2)

The point of this section: **the UI hiding a control proves nothing.** Each row must be attempted with the control bypassed, either by a direct API call or by a form posted from a session that shouldn't be allowed.

Since `20260727190000`, know which layer you are testing (03-Architecture.md §5.0). RLS answers *"is this person a member of this trip?"* and nothing finer. Role rules (viewer versus editor versus organizer) are enforced in the server action, so the way to test them is to **post the action**, not to call PostgREST. A direct API call that succeeds where the UI would refuse is usually TC-E17, not a vulnerability.

That split decides where each row can be automated. Anything answerable by PostgREST lives in `frontend/tests/api/permissions.spec.ts` and needs no browser. TC-E08, TC-E09 and TC-E10 do not belong there, because they test the action rather than the database, so they need a signed-in session posting the form with the UI bypassed. They are declared as placeholders so the sheet shows them Blocked; a row with no spec would sit on "Not Run", which reads as nobody having tried.

PostgREST also resolves an RPC by argument name before it checks permissions. Get a name wrong and the answer is `PGRST202` ("function not found") rather than `42501`, so a test asserting only that the call failed would pass while proving the function is unreachable rather than protected. `RPC_ARGS` in that spec mirrors the signatures in `supabase/migrations`, and the assertions fail loudly on `PGRST202`.

| ID | Rule | How to attempt it | Expected | Status |
|---|---|---|---|---|
| TC-E01 | Anon cannot call the RPCs | `POST /rest/v1/rpc/create_trip` with only the anon key | `42501 permission denied for function create_trip` | **Verified** (automated, passing 2026-07-28) |
| TC-E02 | Same for the rest | Repeat for `update_trip`, `trip_days_at_risk`, `move_activity`, `preview_invite`, `join_trip_by_invite` | `42501` on every one | **Verified** (automated, passing 2026-07-28) |
| TC-E03 | Anon cannot read trips | `GET /rest/v1/trips` with the anon key | Empty array — never a row, never an error that confirms one exists | **Verified** (automated, passing 2026-07-28) |
| TC-E04 | Non-members cannot read | As user B, `GET /rest/v1/trips?id=eq.<A's trip>` | Empty array | Ready |
| TC-E05 | Non-members cannot read days | As user B, `GET /rest/v1/days?trip_id=eq.<A's trip>` | Empty array | Ready |
| TC-E06 | No self-escalation | As a viewer, `PATCH /rest/v1/trip_members?id=eq.<own row>` with `{"role":"owner"}` | Rejected by the `trip_members_guard` trigger: "Only the trip owner can change member roles" (F3 AC7) | Ready |
| TC-E07 | Attendance is still allowed | Same row, `{"attendance":"maybe"}` | Succeeds — the guard blocks `role`, not the whole row | Ready |
| TC-E08 | Viewers cannot write activities | As a viewer, post the add-activity form | Refused: "You don't have permission to do that on this trip." | Ready (guard) — spec is a placeholder; needs a posted action, not a PostgREST call |
| TC-E09 | Editors cannot edit the trip | As an editor, post the settings form | Same refusal | Ready (guard) — spec is a placeholder; needs a posted action, not a PostgREST call |
| TC-E10 | Editors cannot delete the trip | As an editor, post the delete form | Same refusal | Ready (guard) — spec is a placeholder; needs a posted action, not a PostgREST call |
| TC-E11 | Owner-only invites | As an editor, `GET /rest/v1/trip_invites` | Empty array | **Verified** (automated, passing 2026-07-28) |
| TC-E12 | Cross-trip move blocked | Call `move_activity` with a `p_to_day_id` from another trip | "An activity cannot move to a different trip" | Ready — spec is a placeholder; needs two trips with days |
| TC-E13 | Range cap at the DB | Call `create_trip` directly with a 3-year range | "A trip cannot be longer than a year" — the Zod check is not the only gate | **Verified** (automated, passing 2026-07-28) |
| TC-E14 | Non-owner cannot reconcile days | As an editor, call `update_trip` directly | "Trip not found, or you are not its organizer" — and **no days are deleted** | Ready |
| TC-E15 | Profiles are not writable by others | As user B, `PATCH /rest/v1/users?id=eq.<A>` | No rows affected | **Verified** (automated, passing 2026-07-28) |
| TC-E16 | Profiles are not *readable* by strangers | As user B who shares no trip with A, `GET /rest/v1/users?id=eq.<A>` | Empty. Before `20260727190000` every authenticated user could read every profile, emails included | **Verified** (automated, passing 2026-07-28) |
| TC-E17 | **Accepted by design, not a finding.** A viewer who bypasses the server action and writes to `activities` directly *succeeds* — RLS only asks whether they are a member | As a viewer, `POST /rest/v1/activities` with a valid `day_id` | The row is written. This is the cost of §5.0: role rules live in the action, and the action is the thing to test (TC-E08). Report it only if the *action* lets a viewer through | Ready |

---

## 8. F — States, responsive and accessibility

| ID | Check | Expected | Status |
|---|---|---|---|
| TC-F01 | Dashboard with no trips | Empty state with a "Create a trip" call to action | **Verified** (automated, passing 2026-07-28) |
| TC-F02 | Loading | `dashboard/loading.tsx` and the timeline skeleton show during navigation, no layout jump | Ready |
| TC-F03 | Error boundary | Force a failure; `error.tsx` shows a readable message and a retry, never a stack trace | Ready |
| TC-F04 | Unknown trip | `not-found.tsx` with a route back to the dashboard | **Green for the wrong reason.** The spec asserts only `status < 500`, so it would pass whatever rendered — and what renders today is the framework's bare 404, not `trips/[tripId]/not-found.tsx`. See the note under §10 |
| TC-F05 | Mobile ≤ 640 px | The four trip views (Overview, Timeline, Map, Budget) appear as a fixed bottom bar clear of the iOS home indicator | **Verified** (automated, passing 2026-07-29) |
| TC-F06 | Desktop | The same four as inline tabs under the trip header; Map and Budget marked "Soon"; exactly one tab is `aria-current` | **Verified** (automated, passing 2026-07-29) |
| TC-F07 | Dark mode | Every screen is legible; no fixed light-only colours | Ready |
| TC-F08 | Keyboard | Every control is reachable by Tab with a visible focus ring; dialogs trap focus and close on Escape | **Verified** (automated, passing 2026-07-28) |
| TC-F09 | Screen reader | Button-styled links announce as **links**, not buttons; icon-only buttons have labels | Ready |
| TC-F10 | Console | No React or Base UI warnings on any Phase 1 screen | **Verified** (automated, passing 2026-07-28) |

---

## 9. G — End-to-end scenarios

**E2E-1 — Organizer, solo (runnable today).**
Sign up → confirm the email → log in → create a trip → land on the timeline and count the days → open the dashboard and check the card counts → Settings, rename, extend the dates by two days → shorten them back → delete the trip with the typed confirmation → the dashboard is empty again.
*Covers:* UC-01 to UC-06, UC-14. **Status: partly automated.** Sign-in, trip creation and the five-day count are now asserted on every run (TC-A06, TC-B01). Editing dates, the day-reconciliation confirmation and deletion are still unwalked. The scenario is left as a placeholder rather than duplicating suites A and B, and should be assembled from them once TC-B08 to TC-B14 exist.

**E2E-2 — Organizer invites a group.**
Organizer generates an editor link and a viewer link → pastes both into a chat → the editor opens theirs while signed out, signs up, and lands inside the trip → the viewer does the same → the roster shows three people → the editor adds activities, the viewer cannot → the organizer demotes the editor → the organizer revokes the remaining link and confirms it no longer works.
*Covers:* UC-07 to UC-13. **Status: Blocked.** Steps 7 and 8 in the build plan.

**E2E-3 — A real group plans a real trip (the Phase 1 exit criterion).**
Four people, a real destination, a week of planning without the developer intervening: days filled with activities, statuses moving from idea to confirmed, activities dragged between days, someone joining late, someone leaving.
*Covers:* the whole of Phase 1. **Status: Blocked.** Needs steps 5 to 9.

**E2E-4 — Permission walk.**
The same trip opened by all three roles in three browsers, walking every control on every screen, then repeating each blocked action through the API with the UI bypassed (§7).
*Covers:* PRD §7 check 2. **Status: Partly ready.** The trip half works now; activities and members do not.

---

## 10. H — Regression checklist

Things already found and fixed. They must stay fixed.

> **Defect found 2026-07-29 while building TC-D12, fixed 2026-08-03.** A
> `notFound()` thrown from a layout bubbled *past* the `not-found.tsx` beside
> it, so a non-member got the framework's bare "404 / This page could not be
> found." while a non-owner opening Settings — thrown from a *page* — got the
> designed one. Nothing leaked, since both still returned 404; what was lost was
> the explanation and the route back.
>
> The obvious fix does not work, and the reason is worth keeping. Moving the
> check into each page reaches the nested boundary but answers **200**: the trip
> layout above renders first and commits the response before the page ever
> throws. Putting the boundary one segment up at `app/trips/not-found.tsx` does
> nothing either — a layout's throw is caught by the **root** boundary and
> nothing between. So the gate stayed in the layout and the file moved to
> `app/not-found.tsx`, which tells the trip case apart by pathname.
>
> TC-B17 now asserts both halves, status *and* copy, because getting one right
> while breaking the other is exactly what happened twice while fixing this.

| ID | What broke | How to catch it returning | Status |
|---|---|---|---|
| REG-01 | Base UI logged "expected a native `<button>` because the `nativeButton` prop is true" — `<Button render={<Link/>}>` renders an `<a>` | Open `/`, `/dashboard`, `/dashboard/new`, a trip timeline, and the user menu with the console open. It must stay clean | Fixed, now guarded by an automated check (passing 2026-07-28) |
| REG-02 | The same fix must not turn links into buttons | Inspect any button-styled link: it is an `<a href>` with **no `role="button"` and no `type="button"`**. Right-click → "Open in new tab" works | Fixed, now guarded by an automated check (passing 2026-07-28) |
| REG-03 | The reverse warning: a menu item rendering a real `<button>` while `nativeButton` defaults to false | Open the user menu — console clean, and Sign out still submits its form | Fixed, now guarded by an automated check (passing 2026-07-28) |
| REG-04 | The delete confirmation compared the typed name against a hidden form field | Post the delete form with a tampered `expectedName`; the stored name is what counts | Fixed |
| REG-05 | `trips.description` existed on the form but not in the schema | Save a description and reload Settings | Fixed |
| REG-06 | Raw Postgres text reaching the UI | Force any action to fail; the message must be a plain sentence | Ready |
| REG-07 | Every dropdown menu crashed — `DropdownMenuLabel` renders Base UI's `Menu.GroupLabel`, which throws "MenuGroupContext is missing" outside a `Menu.Group`. It took down the account menu (so **sign out was unreachable**), the activity menu and the member actions menu | Open each of the three menus with the console open; they must render and stay clean | Fixed, now guarded by an automated check (passing 2026-07-28) |
| REG-08 | Server logs printed `[action:createTrip] {}` — logging an Error-shaped value directly prints nothing useful, because `message` and `stack` are non-enumerable | Force an action to fail; the log line must carry `message`, and `code` when Postgres supplied one | Fixed |
| REG-09 | Creating a trip failed with `42501 new row violates row-level security policy for table "trips"`, while the caller satisfied the policy on every measurable count | Create a trip, then edit and delete it. A 42501 from any of the three means the policy rewrite in `20260727190000` regressed — read the `create_trip` privilege row in 03-Architecture.md §9 before treating it as new | Fixed by rewrite |
| REG-10 | Accounts created before the `handle_new_user()` trigger existed had no `public.users` row, so `trips.owner_id` could not satisfy its foreign key | Sign in with the oldest account and create a trip. A `23503` means the backfill missed someone | Fixed — though it turned out not to be the cause of REG-09 |
| REG-11 | `supabase.auth.signOut()` defaults to global scope, so it revokes every refresh token the user holds rather than only the calling browser's. TC-A12 running as the owner killed every other owner session mid-run, and those specs failed as empty pages and missing menus rather than as an auth error | Keep TC-A12 on the editor account. If owner-session specs start failing in clusters while passing alone, suspect this before the selectors. This is a product decision rather than a defect: signing out on a phone also signs out a laptop. `scope: 'local'` in `app/actions/auth.ts` changes it | Contained in the suite; the product behaviour is unchanged and deliberate |
| REG-12 | Every formatter in `lib/format.ts` passed `undefined` as its locale, i.e. "use whatever this machine has". Node and the browser do not have the same one, so the server wrote `US$0.00` where the client wrote `$0.00` and React threw a hydration mismatch that regenerated the whole subtree. It stayed invisible while money and dates were only rendered by *server* components; the first client component to format an amount hit it immediately. The same crack had already cost a debugging round on TC-D05, where the test process rendered "10 Aug" and the dev server "Aug 10" | The locales are pinned as `DATE_LOCALE` / `MONEY_LOCALE` at the top of `lib/format.ts`. A new `toLocaleDateString(undefined, …)` anywhere brings it back — grep for it. TC-F10 fails on any console warning, which is what would catch it next time | Fixed 2026-08-05 |
| REG-13 | An optimistic drag was undone at random. Two server actions in quick succession each call `revalidatePath`, and the two RSC payloads are **not guaranteed to arrive in the order they were asked for**; an effect that trusts "whatever arrived last" writes the pre-drag value back, and nothing corrects it because the newer payload has already been and gone. On screen the card walks back to where it came from, sometimes, with no error at all. TC-K09 failed roughly one full run in one and passed alone every time — it read exactly like the worker-count overload it was not | `ExpenseBoard` keeps a `pending` map of moves the server has not confirmed and re-applies them over any payload that disagrees. **`TimelineBoard` has the same shape and the same hole** and has not been changed. If a dragged activity starts jumping back on the timeline, this is why | Fixed for the budget board; open for the timeline |
| REG-14 | TC-B02 passed only because of litter. The dashboard renders its nearest trip as a hero and the rest as cards, so a row asserting card contents needs *something else* to be leading — which abandoned fixtures happened to provide. Suite K's trip names had never been added to `scripts/clean-test-trips.py`, so budget fixtures piled up and quietly propped it up. Cleaning the account for the first time made the trip under test the lead, and the card vanished | TC-B02 now creates its own nearer trip so the assumption is written down instead of inherited. Keep `FIXTURE_NAMES` in step with the specs — a name missing from it is a leak nobody notices | Fixed 2026-08-05 |
| REG-15 | An equal split charged members who had said they were not coming. The rule lived on the server — `rosterOf().sharing` in `app/actions/expenses.ts` skips anyone whose attendance is `'no'` — but the expense dialog posted **every** member id whenever the split was "equally", and an explicit participant list is read as a subset chosen by hand, which deliberately outranks attendance. So the server's rule was correct and never reached, and the split looked right until somebody counted who was in it. Fixing it on the server was impossible: there is no way to tell an implied "everyone" from a hand-picked list that happens to be everyone | "Equally" now posts no participant list at all (`components/budget/expense-dialog.tsx`). TC-K13 asserts "split 1 of 2" on a two-person trip with one member not coming. If a new split control starts sending ids for the equal case, this comes straight back | Fixed 2026-08-05 |
| REG-16 | TC-K09 reloaded to prove a drag had reached the server, and the reload was cancelling the request it was checking. The two assertions before it are satisfied by the optimistic paint alone, so they pass the instant the drop lands and the navigation happens mid-write. It failed as "the move did not stick", which is exactly how a broken write looks | `ExpenseBoard` flags unconfirmed moves with `data-saving` on `[data-testid="expense-board"]`, and the spec waits for it to clear before reloading. Any new spec that reloads to check an optimistic write needs the same wait — asserting the paint and then navigating proves nothing | Fixed 2026-08-05 |

---

## 10b. K — Budget and settlement *(F6 / UC-22 – UC-26)*

Suite **K**, not the letter after J: A–I are the sections above and J is the
automation map below, so Budget takes the first free one. Spec:
`tests/e2e/budget.spec.ts`.

The arithmetic is what these rows are for. Three invariants from
`docs/03-Architecture.md` §6.3 sit under all of them — the shares of an expense
sum to it, balances across a trip sum to zero, and settling *n* participants
takes at most *n − 1* transfers — and `lib/settlement.ts` raises rather than
returns a wrong answer when any of them breaks. **The common fund counts as a
participant**, which is what makes the end-of-trip refund come out of the same
greedy pass instead of needing a rule about refunds (TC-K10).

Rows **K14 to K19** arrived with Phase 2c (migration `20260806090000`), which
closes the biggest hole left in F6: the settlement list was recomputed from the
balances on every read, so paying somebody back changed nothing on screen. A
recorded transfer is not a flag on a suggestion — it is one more pair of entries
in the balance map, exactly like a fund contribution, and the suggestion stops
being produced because the balances behind it moved. TC-K14 is the row that
holds that line.

Rows **K11 to K13** arrived later the same day with the two-pane rework: a budget
target to measure the total against, a filter for the draft queue, and the one
that is a genuine defect rather than a new feature — an equal split was charging
members who had already said they were not coming. That last row is worth reading
before touching the split: the rule lives on the server, and the bug was the
*client* posting a participant list that overrode it.

Rows K07 to K10 arrived on 2026-08-05 with the screen rework: one text box and
Enter instead of a dialog, an expense allowed to exist before anyone knows what
it cost or who paid, and categories you drag between. The line those rows draw
is the one the whole feature turns on — **a draft counts toward the total and
never toward a balance.** It has been spent; it just has nobody on the other
side of it yet.

| ID | AC / UC | Precondition | Steps | Expected | Status |
|---|---|---|---|---|---|
| TC-K01 | UC-22 | A trip with no expenses | Log two expenses | Both listed; the total is their sum, and it survives a reload | Ready |
| TC-K02 | UC-23 | A trip, the expense dialog open | Enter 30.00, split "custom", assign 20.00 | Refused, naming the 10 that is unaccounted for — and the form keeps what was typed. Fixing the amount saves it | Ready |
| TC-K03 | UC-24 | An expense of 100.00 | Edit the amount and description | Both change, and the total follows | Ready |
| TC-K04 | UC-24 | Two expenses | Delete one, confirming | It goes, and comes off the total | Ready |
| TC-K05 | UC-23 · UC-25 · UC-26 | A trip with two members | Log 0.05 split equally | Shares are 0.03 / 0.02 — the odd hundredth goes to the earliest joiner rather than being lost. Balances are +0.02 / −0.02 and settle in one transfer | Ready |
| TC-K06 | UC-22 · UC-24 | A trip with an organizer and a viewer | Each logs an expense; read the controls | The viewer logs one — paying for lunch is not an editing right — but gets no edit or delete on the organizer's. The organizer gets both on either | Ready |
| TC-K07 | UC-22 | A trip, on the budget screen | Type "Dinner 45.50" into the Food box and press Enter; then "Grab 12k" into Travel | Each becomes an expense filed in the section it was typed into. The preview shows the parsed amount **before** Enter, and "12k" is twelve thousand | Ready |
| TC-K08 | UC-22 · UC-24 | A trip, on the budget screen | Type a line with no number; fill the amount on the row; then pick a paying side | It saves as a draft — counted in the total, absent from the balances, and the nudge says how many. An amount alone keeps it a draft; choosing who paid is what puts it in the ledger, splitting it in the same move | Ready |
| TC-K09 | UC-22 | An expense filed under Food | Drag its handle onto the Travel section | It lands in Travel and stays there through a reload. Category is one column, so nothing about the split or the amount changes | Ready |
| TC-K10 | UC-25 · UC-26 | A trip with an empty fund | Put 100.00 in; log 40.00 paid from the fund | The panel says 60.00 left, and the settlement list says the fund owes the contributor 60.00 — the refund is the same arithmetic seen from the other end | Ready |
| TC-K11 | UC-25 | A trip with no budget set | Set a budget of 500; log 120, then 600 | With no target there is no bar at all — a trip without one is normal, not a gap. With one, the meter reads "of 500.00", then "380.00 left", then flips to "over" and names the overrun | Ready |
| TC-K12 | UC-22 | A trip with one priced expense and one draft | Switch to "Needs info", then back to "All" | Only the draft is listed, and sections with nothing left in them disappear along with their quick-add boxes — filing into a view that is deliberately partial is not offered. "All" brings every starter section back, empty ones included | Ready |
| TC-K13 | UC-23 | A trip with two members, one of whom has answered "not going" | Log 40.00 split equally | It splits over the one person who is coming — "split 1 of 2" — and nobody owes anybody. "Equally" means everyone who is *on the trip*, so the form posts no participant list at all and lets the server read the roster; a hand-picked subset still outranks attendance, because naming somebody is an answer about them | Ready |
| TC-K14 | UC-26 · UC-47 | A trip with two members and one 40.00 expense | Mark the suggested transfer as paid; reload | The suggestion is gone and a recorded transfer is in its place, surviving the reload. Both balances read zero, because a recorded transfer is a *pair* of entries in the balance map — nothing in lib/settlement.ts knows what "paid off" means, and the suggestion simply is not recomputed | Ready |
| TC-K15 | UC-23 · UC-46 | A trip with two members | Log 30.00 with the split set to "Everyone except…" and one person ticked | It splits over the rest — "split 1 of 2". Stored as a `subset`: there is no fourth `split_type` and no migration behind this, only an inverted picker, because the commonest real split is everyone minus one and ticking n−1 boxes is why people stop bothering | Ready |
| TC-K16 | UC-22 · UC-49 | Two costs today and one back-dated | Read the day strip; click the older day; click it again | Each date carries its own total, the click filters the ledger to that date, and clicking the selected cell clears it. Undated rows get their own bucket rather than being dropped — quick add stamps today, which is right at the till and wrong the morning after | Ready |
| TC-K17 | UC-54 | A trip with two members and no deposit set | Set 50.00 per person; record one contribution of 50.00 | With no target there is no panel at all. With one, it reads "waiting on 2", then "waiting on 1" once one person has paid — a checklist, not a ledger, and the only F6 surface that says anything useful *before* a trip | Ready |
| TC-K18 | UC-50 | A draft with no amount | Put 300.00 in the estimate; then fill in a real 280.00 | The estimate shows and counts toward nothing: not the trip total, not the balances, and the row is still a draft. Filling in the real amount is what moves it. An estimate that produced a share would push the balances off zero, which is why the three places that decide (`inLedger`, `sharesFor`, `expense_shares_add_up`) all ignore it | Ready |
| TC-K19 | UC-53 | A trip with one expense whose description contains a comma | Request `/trips/:id/budget/export` from the signed-in context | 200, `text/csv`, and the description is quoted correctly. Authorization is `getTripContext` — the same membership gate the page uses, so there is no second check to keep in step. There is deliberately no import to match | Ready |

> **Not covered here, and worth knowing.** Money is stored as integer hundredths
> of the currency unit, which is wrong for a zero-decimal currency like VND: a
> three-way split leaves remainders in hundredths of a dong that nobody can pay.
> It is recorded in the migration and in the Scope sheet rather than tested,
> because the currency question is deferred — a per-currency exponent belongs
> with reopening it, not before.

---

## 11. I — Not testable yet

| Area | Feature | Blocked by |
|---|---|---|
| Map | F5 — places, pins, activity↔place links (UC-19 to UC-21) | Phase 3 schema |
| Decisions | F7 — votes and comments (UC-27, UC-28) | Phase 4 schema |
| Public share | F8 — `share/[slug]` (UC-29, UC-30) | Phase 4; the route renders a placeholder |
| Realtime | F9 — live updates (UC-31) | Phase 4; the tables are already in the `supabase_realtime` publication |
| Prep list | F10 — shared checklist (UC-32 to UC-34) | **Proposed, not committed** (2026-07-29). No `trip_tasks` migration, and the estimated-cost bridge needs Phase 2 |
| Member labels | F11 — responsibility tags (UC-35) | **Proposed, not committed** (2026-07-29). One column on `trip_members`; small enough to land in Phase 1 |
The last two are deliberately not TC rows. A case ID implies an agreed behaviour worth failing over, and these are still an argument — adding fourteen Blocked rows would move the denominator without telling anyone anything. They graduate into suite rows when the design is committed, not before.

---

## 12. J — Automation coverage

Setup, credentials and the writeback are documented in **06-Test-Automation-Setup.md**. This section is only the map from a row here to the spec that runs it.

```
cd frontend
npm run test:e2e        # everything; writes results to the sheet
npm run test:e2e:api    # suite E only, no browser, ~5s
npx playwright test --grep "TC-B01"
```

| Section | Spec | Automated | Notes |
|---|---|---|---|
| §3 A — accounts | `tests/e2e/auth.spec.ts` | 9 of 14 | TC-A01 is opt-in (`E2E_ALLOW_SIGNUP=1`) — it creates a real account each run |
| §4 B — trips | `tests/e2e/trips.spec.ts` | 17 of 25 | TC-B01 creates and then deletes its trip in a `finally`, so a failed assertion cannot leave an orphan |
| §5 C — timeline | `tests/e2e/timeline.spec.ts` | 20 of 21 | The pool, the time picker and both drag directions all build and tear down their own trip |
| §6 D — members | `tests/e2e/members.spec.ts` | 16 of 17 | TC-D05 and TC-D17 landed 2026-08-03 with the expiry control and nullable attendance. TC-D08 is the only one left, and its blocker is a clock rather than a missing feature |
| §7 E — enforcement | `tests/api/permissions.spec.ts` | 7 of 17 | No browser. Six rows wait on **fixture ids**, not on a login (see §2); TC-E17 asserts a write **succeeds** — that is §5.0 working, not a hole |
| §8 F — states, a11y | `tests/e2e/states-a11y.spec.ts` | 6 of 10 | TC-F05/TC-F06 pin the nav to four views and would catch a fifth tab; TC-F09 needs a human with a screen reader |
| §9 G — journeys | `tests/e2e/journeys.spec.ts` | 0 of 4 | E2E-3 is four real people for a week; it will never be a spec |
| §10b K — budget | `tests/e2e/budget.spec.ts` | 19 of 19 | Built 2026-08-03, grown to ten on 2026-08-05 with the fund, drafts and categories, to thirteen the same day with the budget target, the ledger filter and the attendance-aware split, and to nineteen with Phase 2c — recorded transfers, "everyone except", the day strip, deposits, estimates and the CSV. Fifteen run on a solo trip; TC-K05, TC-K06, TC-K13, TC-K14, TC-K15 and TC-K17 open a second context, which is most of what the row costs |
| §10 H — regressions | `tests/e2e/regression.spec.ts` | 4 of 11 | The console and DOM checks — the cheapest real coverage here |

**Parallelism is capped at two workers** (`playwright.config.ts`) — four originally, three on 2026-07-29, two on 2026-08-03. Every browser row builds a real trip against the cloud project, and `proxy.ts` verifies the JWT over the network on each request; at eight workers the dev server queued badly enough that assertions timed out in clusters.

**Two is not a floor, and lowering it further is the wrong instinct.** Runs that lose exactly one row, a different one each time, all green alone, look like overload and usually are not. Dropping to one worker was tried on 2026-08-03: nine minutes instead of four, and two failures instead of one. The real cause was a fixture clicking a dialog trigger straight after a navigation — a click on a not-yet-hydrated client component is perfectly actionable, lands, and does nothing, so the spec waits out its timeout on a field that will never appear. Slower runs make hydration later, not sooner. `openDialog` in `tests/support/fixtures.ts` is the fix. Check for a click that raced the page before touching the worker count, and check both before the selectors.

**Conventions.** The case ID goes first in the test title (`test('TC-B01 creating a trip…')`), which is how a result finds its row. A title may carry more than one ID, and `REG-03 / REG-07 …` writes both. A case whose feature does not exist is `test.fixme()`, which reports Blocked. Never let a Stub row go green.

**What the count means.** 82 of 125 passing is not 66% of the product tested. Six rows in suite E wait on fixture ids rather than on any missing feature, three more are deliberate `test.fixme` placeholders, and the rest are Blocked behind features that do not exist yet. What the passing rows do buy is that auth, trip creation, the whole timeline — including the unscheduled pool, the time picker and both drag directions — the whole member and invite loop, the anonymous API surface, and four fixed regressions cannot rot unnoticed.

> The sheet is built from this file and does not add rows by itself: the reporter writes results into rows that already exist and skips anything else with `is not a row in 'Test Cases'`. TC-C15 to TC-C21 were added to the sheet on 2026-07-29 and sit on "Not Run" until the next run fills them. Add a case here and to the sheet in the same pass, or the result quietly goes nowhere.

---

*Keep the Status column honest. It is the fastest way to tell a broken feature from an unbuilt one, so update it in the same change that moves a row from Stub to Ready. The sheet's Result column looks after itself and should not be hand-edited.*
