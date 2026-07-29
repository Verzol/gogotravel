# GoGoTravel
Collaborative Group Trip Planner

See `docs/` for project documentation, starting with `docs/03-Architecture.md` for how the pieces fit together. `CLAUDE.md` has the day-to-day commands.

**New to the project?** `docs/07-Handoff-Guide.md` is the one to read first — what Phase 1 actually contains, what access you need from the owner, and which four traps have already cost someone a debugging session.

## Getting started

**1. Get access.** You'll need:
- Write access to this repo.
- A member invite to the Supabase project (Project Settings → Team, ask the owner). You need the URL and anon key from Project Settings → API; both are browser-safe, RLS still applies. The `service_role` key belongs nowhere in this repo.
- Node 24 and the [Supabase CLI](https://supabase.com/docs/guides/cli) (2.x).

**2. Clone and install.**
```bash
git clone https://github.com/Verzol/gogotravel.git
cd gogotravel/frontend
npm install
cp .env.example .env.local   # fill in the two Supabase values
npm run dev                  # -> http://localhost:3000
```

**3. Check migrations are current.** `supabase/` holds the schema. From that directory:
```bash
supabase migration list --linked
```
Compare against `supabase/migrations/` — don't assume the cloud project is caught up.

**4. Optional: run the test suite.** Playwright specs live in `frontend/tests/`, keyed to the IDs in `docs/05-Test-Plan.md`. Full setup (test accounts, the Google Sheet writeback, CI) is in `docs/06-Test-Automation-Setup.md`; the short version:
```bash
cd frontend
python ../scripts/seed-test-accounts.py   # set E2E_SEED_ALIAS to your own Gmail first
npx playwright install chromium
npm run test:e2e
```
Nothing here is required to work on the app — specs that need an account skip themselves without one, and the sheet writeback no-ops without `GOOGLE_SHEETS_ID`.

**5. Read before changing structure.** `CLAUDE.md` documents the rules that aren't obvious from the code: why Supabase imports are confined to four directories (a lint rule enforces it), why RLS is a backstop rather than the source of truth, and what's already been tried and reverted (§10 of the test plan).
