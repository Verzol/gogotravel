# Test Automation Setup

### GoGoTravel — Playwright, the Google Sheet, and the writeback between them

|                        |                                                              |
| ---------------------- | ------------------------------------------------------------ |
| **Document**     | Setup guide                                                  |
| **Product**      | GoGoTravel                                                   |
| **Version**      | 0.1                                                          |
| **Last updated** | 2026-07-28                                                   |
| **Status**       | Working locally. CI configured but never run                 |
| **Related**      | 05-Test-Plan.md (the cases, §12 coverage map) · 05-Test-Plan.xlsx (the source workbook) |

> **What this doc is:** the one-time setup nobody can do for you (the Google Cloud console clicks, the sheet share, the secrets), plus how the writeback behaves once it is running.

## 0. Current state

| Piece | State |
|---|---|
| Playwright | Installed, 105 rows covered, `npm run test:e2e` |
| Google Cloud project | `gogotravel-testing-503802`, **no organization** (see step 2) |
| Service account | `sheets-writeback@gogotravel-testing-503802.iam.gserviceaccount.com` |
| Sheets API | Enabled |
| The sheet | Shared with the service account; writeback confirmed |
| Test accounts | All three seeded. Against the **local** stack all three land in one pass — no confirmation email is sent, so the cloud rate limit that used to block the viewer does not apply |
| Where tests run | **Locally against `supabase start`** since 2026-08-10 (`07-Handoff-Guide.md` §3.2a). CI still runs against the cloud project, which is what keeps that path tested |
| GitHub secrets | 8 of 10 set. The two viewer secrets await that account |
| GitHub Actions | Workflow committed, **never run** — first push to `main` is the real test |

Last full local run (2026-08-10, four workers, local stack): **95 passed, 0 failed, 33 skipped** across the browser suites in 5.4 minutes, plus suite E at 6 passed / 12 skipped.

---

## 1. What you get

After setup, `npm run test:e2e` updates the Google Sheet itself. No copying, no retyping.

```
npm run test:e2e
        │
        ├─ runs the specs in frontend/tests/
        │
        └─ sheets-reporter.ts
                 │  matches TC-B01 in the test title against column A
                 │
                 └─► Google Sheet: Result · Actual Result · Date Run · Tested By
```

Two paths write to the sheet, and they do different jobs:

| Path                                       | Fills                                                                              | When                                        |
| ------------------------------------------ | ---------------------------------------------------------------------------------- | ------------------------------------------- |
| **Playwright reporter**              | `Result`, `Date Run`, `Tested By`, and `Actual Result` for failures        | Every run, automatically, no model involved |
| **The `google-sheets` MCP server** | Anything needing judgement — triage prose, moving a row from`Stub` to `Ready` | When you ask Claude Code to                 |

The reporter does the mechanical half. The MCP server covers what needs a judgement call.

---

## 2. The pieces

| File                                            | What it is                                                                           |
| ----------------------------------------------- | ------------------------------------------------------------------------------------ |
| `frontend/playwright.config.ts`               | Projects (`api`, `chromium`, `mobile-390`), the dev/prod web server, reporters |
| `frontend/tests/auth.setup.ts`                | Signs in once per role, saves the cookie jar                                         |
| `frontend/tests/support/env.ts`               | Reads accounts and Supabase config; hands out JWTs for suite E                       |
| `frontend/tests/api/permissions.spec.ts`      | Suite E — the PostgREST and RPC checks                                              |
| `frontend/tests/e2e/*.spec.ts`                | Suites A–D, F, the regression list, the journeys                                    |
| `frontend/tests/reporters/sheets-reporter.ts` | The writeback                                                                        |
| `.mcp.json`                                   | The`google-sheets` MCP server, service-account auth                                |
| `.github/workflows/e2e.yml`                   | The same suite on push, with secrets                                                 |

---

## 3. One-time setup

### Step 1 — Put the workbook in Google Sheets

1. Open [drive.google.com](https://drive.google.com) → **New** → **File upload** → `docs/05-Test-Plan.xlsx`.
2. Right-click the uploaded file → **Open with** → **Google Sheets**.
3. **File** → **Save as Google Sheets** if it opened in the preview converter.
4. Copy the spreadsheet ID out of the URL, the long string between `/d/` and `/edit`:

```
https://docs.google.com/spreadsheets/d/1AbC...XyZ/edit#gid=0
                                        ^^^^^^^^^^ this is GOOGLE_SHEETS_ID
```

> **Do not rename the header cells.** The reporter finds its columns by header text (`Test ID`, `Result`, `Actual Result`, `Date Run`, `Tested By`). Rows may be sorted, filtered, recoloured or reordered freely; only row 1 is load-bearing.

### Step 2 — Create the service account

A service account is a Google identity that is not you. It sees only what you explicitly share with it, and its credentials do not expire, which is why it works unattended in CI where OAuth cannot.

1. [console.cloud.google.com](https://console.cloud.google.com) → project dropdown → **New Project** → name it `gogotravel-testing`.
   - **Set Location to "No organization".** If the project lands inside an organization, key creation fails with `iam.disableServiceAccountKeyCreation`, a "secure by default" policy that many orgs now enforce and that only an Organization Policy Administrator can lift. A project with no parent org does not inherit it. Verify with `gcloud projects describe <id> --format="value(parent.type)"`: **empty output is what you want.**
2. **APIs & Services** → **Library** → search **Google Sheets API** → **Enable**. Do this *before* step 4. A key issued on a project without the API enabled authenticates fine and then fails every call with `403 … has not been used in project … before or it is disabled`, which reads like a sharing problem but is not one. From the CLI: `gcloud services enable sheets.googleapis.com --project=<id>`.
3. **APIs & Services** → **Credentials** → **Create credentials** → **Service account**.
   - Name: `sheets-writeback`. Skip the optional role and access steps, since it needs no project-level role, only the sheet share in step 3.
4. Open the new service account → **Keys** → **Add key** → **Create new key** → **JSON** → **Create**.
5. Save the downloaded file into `secrets/` in this repo and point `GOOGLE_SERVICE_ACCOUNT_KEY_FILE` at it.

> `secrets/` and `*-sa-key.json` are already in `.gitignore`. Treat that file as a password: anyone holding it can read and write every sheet shared with the account. If it ever lands in a commit, delete the key in the console and issue a new one; rewriting history is not enough.

> **If your organization blocks key creation and you cannot move the project out**, there are two keyless routes: `gcloud auth application-default login --scopes=https://www.googleapis.com/auth/spreadsheets` for local runs, and Workload Identity Federation for GitHub Actions. Neither produces a file that can leak, which is what the policy is pushing you toward anyway.

### Step 3 — Share the sheet with it

1. Open the key file and copy the `client_email` value. It looks like
   `sheets-writeback@gogotravel-testing.iam.gserviceaccount.com`.
2. In the Google Sheet: **Share** → paste that address → **Editor** → untick "Notify people" → **Share**.

Without this step every write returns `403`: the account exists but has been shown nothing.

### Step 4 — Local environment

Add to `frontend/.env.local` (it is gitignored, and Playwright loads it the same way `next dev` does):

```bash
# Writeback
GOOGLE_SHEETS_ID=1AbC...XyZ
GOOGLE_SERVICE_ACCOUNT_KEY_FILE=../secrets/gogotravel-sa-key.json

# Test accounts (§2 of the test plan) — written by scripts/seed-test-accounts.py.
E2E_OWNER_EMAIL=you+gogo-owner@gmail.com
E2E_OWNER_PASSWORD=...
E2E_EDITOR_EMAIL=you+gogo-editor@gmail.com
E2E_EDITOR_PASSWORD=...
E2E_VIEWER_EMAIL=you+gogo-viewer@gmail.com
E2E_VIEWER_PASSWORD=...

# Optional fixture ids that let suite E aim at real rows.
# E2E_TRIP_ID=...
# E2E_DAY_ID=...
# E2E_OWNER_USER_ID=...
# E2E_VIEWER_MEMBER_ROW_ID=...
```

Then install the browsers once:

```bash
cd frontend
npx playwright install chromium
```

**Creating the accounts.** `python scripts/seed-test-accounts.py` signs up all three through the public endpoint and writes the block above, generating a fresh 24-character password each. Two things to know:

- The project has `mailer_autoconfirm: False`, so each account exists but **cannot sign in until its confirmation link is opened**. Use `you+gogo-owner@gmail.com` style aliases, because Gmail delivers every `+tag` to the same inbox and all three links then arrive in one place. Never `@example.com`: it is a reserved domain that accepts no mail, so those accounts can never be confirmed.
- Supabase's built-in SMTP rate-limits confirmation emails to a couple per hour on the free tier. If the third signup returns `email rate limit exceeded`, wait and re-run. The script leaves already-created accounts alone and only fills in what is missing.

Check the setting rather than assuming it: `GET {SUPABASE_URL}/auth/v1/settings` returns `mailer_autoconfirm`.

### Step 5 — Turn on the MCP server

`.mcp.json` is already committed. It runs `uvx mcp-google-sheets`, so it needs [uv](https://docs.astral.sh/uv/) on your PATH (`uv --version`; already present on this machine).

**The version is pinned on purpose** (`--with "mcp<2" mcp-google-sheets@0.6.3`). It used to say `@latest`, which broke on 2026-07-29: `mcp` 2.0.0 dropped `mcp.server.fastmcp`, and `mcp-google-sheets` 0.6.3 still imports it, so every start crashed with `ModuleNotFoundError: No module named 'mcp.server.fastmcp'` and `/mcp` showed only `Failed to reconnect to google-sheets: -32000`. Because `@latest` re-resolves on every launch, a server that worked yesterday can break with no local change. Lift the pin only after checking upstream has moved to the 2.x API.

The key path defaults to `secrets/gogotravel-testing-503802-327ca468f171.json`, relative to the repo root, so no shell setup is needed. To point it somewhere else, export the variable in the shell **before** launching Claude Code — it is read from that process's environment, not from `frontend/.env.local`:

```powershell
$env:GOOGLE_SERVICE_ACCOUNT_KEY_FILE = "D:\gogotravel\secrets\gogotravel-sa-key.json"
```

Restart Claude Code, then run `/mcp` and approve the `google-sheets` server. After that you can ask for things like *"mark TC-B09 as failed, the two new days landed at the start instead of the end"* and it will find the row and write it.

### The second sheet — Scope

There are two linked spreadsheets, and only one of them is written by the test run:

| Sheet                | Env var                  | Written by                                       |
| -------------------- | ------------------------ | ------------------------------------------------ |
| `05-Test-Plan`     | `GOOGLE_SHEETS_ID`     | `sheets-reporter.ts`, after every Playwright run |
| `GoGoTravel - Scope` | `GOOGLE_SCOPE_SHEET_ID` | `node scripts/sync-scope-sheet.mjs`, by hand   |

`python scripts/clean-test-trips.py` deletes fixture trips left behind by failed runs. `deleteTrip` in the fixtures is deliberately best-effort — cleanup must never turn a green test red — so every run that dies mid-spec leaks a trip, and after a few red runs the owner account's dashboard is mostly rubble. It signs in as the three E2E accounts and deletes only names listed in its `FIXTURE_NAMES`; anything else is reported and left alone. `--dry-run` lists without touching, `--yes` skips the prompt. Keep `FIXTURE_NAMES` in step with the specs, or a new fixture name becomes a leak nobody notices.

`node scripts/format-test-sheet.mjs` restyles the Test Plan sheet — dark header, frozen row, colored Result chips, zebra banding grouped by Suite, auto-fitted row heights. It is formatting only and never touches a value, since the reporter owns those. Run it after adding rows by hand; the reporter does not reformat. Because banding groups *contiguous* runs of the Suite column, new rows belong next to their suite — a TC-C row appended below suite F bands as a second, separate C block.

The Scope sheet mirrors `docs/GoGoTravel-Scope.csv` exactly — the script clears the tab and rewrites it, formatting included, so editing the sheet by hand only survives until the next sync. Change the CSV, then run the script.

**The CSV needs a title row above the header.** `sync-scope-sheet.mjs` destructures `const [, header, ...dataRows]`, so line 1 is discarded as a title and line 2 must be `Phase,Module,Feature,…`. Without it the whole sheet shifts up a row and the first feature ends up styled as the header.

**Column positions live in one place.** The script keys everything — chip colors, wrapped columns, widths — off the `COL` map at the top rather than raw indices. Adding `Phase` as column 0 (2026-07-29) shifted Status and Priority one to the right, and hardcoded numbers would have painted the colored chips onto the wrong columns with no error. Zebra banding groups contiguous runs of `Phase`, so a row belongs beside its phase; `forwardFill` blanks repeated Phase/Module/Feature cells for readability, which is why the CSV repeats them and the sheet does not.

### Step 6 — GitHub secrets

**Settings** → **Secrets and variables** → **Actions** → **New repository secret**, ten times over. There is no wildcard: a secret name may contain only letters, digits and underscores, so `E2E_EDITOR_*` is rejected. The names must match these exactly, because the workflow reads them by name.

| Secret                            | Value                                        |
| --------------------------------- | -------------------------------------------- |
| `NEXT_PUBLIC_SUPABASE_URL`      | Copy from `frontend/.env.local`            |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Same                                         |
| `GOOGLE_SHEETS_ID`              | From step 1                                  |
| `GOOGLE_SERVICE_ACCOUNT_JSON`   | The key file's**contents**, base64 (below) |
| `E2E_OWNER_EMAIL`               | From `frontend/.env.local`                 |
| `E2E_OWNER_PASSWORD`            | Same                                         |
| `E2E_EDITOR_EMAIL`              | Same                                         |
| `E2E_EDITOR_PASSWORD`           | Same                                         |
| `E2E_VIEWER_EMAIL`              | Same                                         |
| `E2E_VIEWER_PASSWORD`           | Same                                         |

`GOOGLE_SERVICE_ACCOUNT_JSON` is the same credential as the key file, delivered differently. Locally the reporter opens the file at `GOOGLE_SERVICE_ACCOUNT_KEY_FILE`. CI has no such file, since the key is gitignored and must never be committed, so you paste the file's entire contents into this one secret and the reporter reads the key from the environment instead. It is one secret, not one per line of the file.

Base64 is only an encoding, so the private key's newlines survive secret storage and shell quoting:

```powershell
[Convert]::ToBase64String([IO.File]::ReadAllBytes("secrets\your-key.json")) | Set-Clipboard
```

That leaves one long line on the clipboard; paste it as the value. The reporter accepts raw JSON as well, so pasting the file verbatim also works.

> **CI is optional.** Everything runs locally from the key file with no secrets at all. Skip this whole step until you actually want the sheet updated on push; nothing else depends on it.

---

## 4. Running

```bash
cd frontend
npm run test:e2e            # everything
npm run test:e2e:api        # suite E only, fast, no browser needed
npm run test:e2e:ui         # the interactive runner
npm run test:report         # open the last HTML report
npx playwright test --grep "TC-B01"   # one case
```

Set `SHEETS_WRITEBACK=0` to run without touching the sheet. It also stays untouched whenever `GOOGLE_SHEETS_ID` is unset, so a contributor with no credentials gets a normal run and a warning line.

---

## 5. How the writeback decides what to write

**Finding the row.** The test title must start with its ID: `test('TC-B01 creating a trip generates one day per date', ...)`. That ID is matched against column A of the right tab: `TC-*` goes to *Test Cases*, `REG-*` to *Regression*, and `E2E-*` to *E2E Scenarios*. A test with no recognisable ID is simply not written anywhere.

**Status mapping.**

| Playwright             | Sheet`Result`                                                                    |
| ---------------------- | ---------------------------------------------------------------------------------- |
| passed                 | `Pass`                                                                           |
| failed, timedOut       | `Fail`                                                                           |
| `test.fixme()`       | `Blocked` — the feature is not built, which is not the same as a choice to skip |
| skipped by a condition | `Skipped` — usually a missing account or fixture                                |
| interrupted            | `Blocked`                                                                        |

When one ID runs under several projects (chromium and mobile-390), the **worst** verdict wins. A retried test reports only its final attempt.

**Your prose is safe.** `Actual Result` is overwritten only when the cell is empty or already starts with `[auto]`. Type your own triage note into that cell and no future run will touch it. That is the intended division of labour: the machine records what happened and you record what it means.

**Failures never come from the sheet.** If Google is unreachable or the token is bad, the reporter warns and the suite keeps its own exit code. A red build always means a red test.

---

## 6. Adding a test

1. Add the row to the sheet (or to `docs/05-Test-Plan.md` and regenerate) with a fresh ID.
2. Write the spec with the ID first in the title, in the file named in the sheet's `Playwright Spec` column.
3. Run it. The row fills itself in.

Use `test.fixme()` for a case whose feature does not exist yet. It lands as `Blocked`, which is the honest status and keeps the row visible instead of silently missing.

---

## 7. Troubleshooting

| Symptom                                          | Cause                                                                                                                                                                         |
| ------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `[sheets] GOOGLE_SHEETS_ID is not set`         | Expected without credentials. Step 4.                                                                                                                                         |
| `403 ... Sheets API has not been used in project`| The API was never enabled. **Not** a sharing problem despite the 403 — the key authenticates fine, then every call fails. `gcloud services enable sheets.googleapis.com --project=<id>`. |
| `iam.disableServiceAccountKeyCreation`         | The project is inside an organization. Step 2 — recreate it with **No organization**. |
| Browser specs fail in clusters, pass alone       | The global sign-out (§8), not your selectors. |
| `email rate limit exceeded` when seeding         | Supabase free-tier SMTP, roughly 2/hour. Wait and re-run the seeder. |
| API login works, browser form stays on `/login`, and `tsc` errors inside `.next/dev/types/` | Corrupted Next build cache, usually a dev server killed mid-write. `rm -rf frontend/.next`. |
| `403` from the Sheets API                      | The sheet was never shared with the`client_email`. Step 3.                                                                                                                  |
| `[sheets] TC-X is not a row in 'Test Cases'`   | The ID in the test title does not exist in column A.                                                                                                                          |
| `[sheets] 'Test Cases' has no "Result" column` | A header cell in row 1 was renamed.                                                                                                                                           |
| `PGRST202` in suite E                          | An RPC signature changed in`supabase/migrations`. Update `RPC_ARGS` in `permissions.spec.ts` — the test fails loudly on this rather than passing for the wrong reason. |
| Every browser spec skips                         | No`E2E_OWNER_EMAIL`/`PASSWORD`, or the account is not email-confirmed.                                                                                                    |
| Two runs disagree in the sheet                   | Concurrent writers. The workflow has a`concurrency` group; do not also run locally against the same sheet at the same time.                                                 |

---

## 8. Traps

Six failures hit while getting the suite green. Each one's symptom points somewhere other than its cause, which is the only reason they are worth writing down.

**`.env.test.local` cannot override `.env.local`.** `playwright.config.ts` loads both, in that order, and `process.loadEnvFile` leaves a variable alone if it is already set — so the second file can only add keys it does not already have. Measured, because the docstring above the loop reads as though the later file wins:

```
a.env: FOO=from_first     b.env: FOO=from_second
loadEnvFile(a); loadEnvFile(b)  →  FOO = from_first
```

It matters when the temptation arrives to run the app against the local stack while pointing the suite at cloud. That cannot work anyway — Playwright starts `npm run dev`, and Next reads `.env.local` for itself regardless of what the config process did — but this is the reason the obvious workaround also fails, silently and with the suite still green against the wrong database.

**A local run still writes to the shared Google Sheet.** The reporter does not know or care which database the specs ran against, so a local experiment overwrites the Result column for everybody. `SHEETS_WRITEBACK=0` for anything exploratory.

`supabase.auth.signOut()` defaults to `scope: 'global'`, so it revokes every refresh token the user holds. A sign-out spec running in parallel destroys the session of every other spec on that account, and those specs then fail as an empty timeline or a missing menu rather than as an authentication error. It is easy to spend an afternoon fixing selectors that were correct. TC-A12 runs as the editor so nothing else shares its cookie jar. Recorded as REG-11 in the test plan.

`test.fixme()` does not set `expectedStatus`; `test.fail()` does. Detecting a fixme by checking `expectedStatus === "failed"` reports every unbuilt feature as Skipped, which reads as a deliberate choice rather than a gap. Read `test.annotations` instead.

One spec can own several rows. A title like `REG-03 / REG-07 the account menu opens…` covers two IDs, and matching only the first leaves the other on Not Run, which looks identical to a row nobody ever wrote a spec for. The reporter takes every ID in a title.

A row with no spec at all is worse. TC-E08, TC-E09 and TC-E10 sat on Not Run, which reads as "nobody tried" rather than "not covered". Declaring them `test.fixme()` makes them Blocked, so the gap is stated instead of silent. Prefer a declared placeholder over an absent test.

---

*The sheet records what has been run. Update the Status column in 05-Test-Plan.md when the code changes, and leave the Result column to the reporter.*
