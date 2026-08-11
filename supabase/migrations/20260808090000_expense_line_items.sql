-- ==============================================================================
-- Phase 2d: line items — unit price, quantity and a note per expense
-- Architecture Document: 03-Architecture.md (§6.3 split & settlement, §5.0)
-- ==============================================================================
--
-- The thing every group already does before they ever open this app is a
-- spreadsheet: one row per cost, with a unit price, a quantity and a note, and
-- the total worked out by the sheet. "INN91 Homestay — 216,000 × 10 nights =
-- 2,160,000." F6 could store the 2,160,000 and could not store how anybody got
-- there, so the arithmetic went back into a group chat and the app held a
-- number nobody could check.
--
-- Three columns close that, and all three are deliberately inert:
--
--   * `unit_cents` — what one of the thing costs.
--   * `quantity`   — how many were bought.
--   * `note`       — the "Dự kiến" / "thuê của home" column of every real
--                    trip spreadsheet. Free text, no rules attached.
--
-- ==============================================================================
-- WHAT THESE COLUMNS ARE NOT
-- ==============================================================================
--
-- **`quantity` is not the number of people sharing.** Five rented motorbikes
-- split between ten people is quantity 5 and a ten-way split, and conflating
-- the two would divide the bill by the wrong number. Nothing here touches
-- expense_shares, and nothing here may ever be read by a split.
--
-- **`amount_cents` remains the only total that means anything.** All three of
-- the rules that decide whether an expense carries shares — `inLedger` in
-- lib/budget/ledger.ts, `sharesFor` in app/actions/expenses.ts and the
-- expense_shares_add_up constraint trigger — still key on amount_cents and the
-- paying side, exactly as they did when estimated_cents arrived. `unit_cents`
-- and `quantity` record *how the total was arrived at*, not what it means.
--
-- There is deliberately **no CHECK that unit_cents * quantity equals a total**,
-- and it would be wrong to add one. The multiplication can land in either
-- amount_cents or estimated_cents depending on whether the money has been
-- spent yet, a total may also be typed straight in (in which case the app
-- drops unit_cents if it no longer multiplies out, because a stale unit price
-- is worse than none), and a price that was right in March is not wrong in
-- August just because the bill came to something else. The provenance is a
-- record, not an invariant.
--
-- `quantity` is NOT NULL DEFAULT 1 rather than nullable: every row that
-- already exists is honestly "one of these", so there is no backfill and no
-- third state to reason about. `unit_cents` NULL is the meaningful absence —
-- it means the total was typed directly.

ALTER TABLE expenses
    ADD COLUMN quantity INTEGER NOT NULL DEFAULT 1 CHECK (quantity > 0),
    ADD COLUMN unit_cents BIGINT CHECK (unit_cents IS NULL OR unit_cents > 0),
    ADD COLUMN note TEXT CHECK (note IS NULL OR length(note) <= 500);

COMMENT ON COLUMN expenses.quantity IS
    'How many units were bought. NOT the number of people sharing the cost.';
COMMENT ON COLUMN expenses.unit_cents IS
    'What one unit cost, in hundredths. NULL when a total was typed directly.';
COMMENT ON COLUMN expenses.note IS
    'Free text beside the row — "Dự kiến", "thuê của home". No rules attached.';

-- No RLS changes. These are columns on a table whose policies already answer
-- the only question RLS answers here: is the caller a member of this trip.
-- No grant changes either — `authenticated` already holds UPDATE on expenses,
-- and every one of these three columns is written by a plain UPDATE from a
-- server action rather than through create_expense/update_expense. Widening
-- those two RPCs would cost a REVOKE/GRANT pair, a docs §9 row and an
-- RPC_ARGS entry in tests/api/permissions.spec.ts, for columns that change no
-- money and produce no shares.
