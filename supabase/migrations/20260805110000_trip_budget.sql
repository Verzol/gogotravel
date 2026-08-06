-- ==============================================================================
-- Phase 2b — what the group means to spend
--
-- A column on trips rather than a table of its own: a trip has exactly one
-- budget, it is set once and rarely changed, and every reader that wants it is
-- already holding the trip row (getTripContext). A table would be a join for a
-- single scalar.
--
-- **Nullable on purpose, and NULL is not zero.** "Nobody has set a budget" and
-- "the budget is nothing" are different statements, and only the first is the
-- honest default. Stored as 0 instead, every new trip would render as
-- permanently overspent from its first expense — so the CHECK refuses 0 rather
-- than letting that state exist at all.
--
-- Integer hundredths of trips.currency, like every other money column in this
-- schema (see 20260804090000_phase2_expenses.sql). BIGINT for the same reason
-- expenses.amount_cents is: a VND trip runs to eight digits before the
-- hundredths are even applied.
--
-- **No RPC.** Writing this is a plain UPDATE on trips, and the existing
-- "Owner writes the trip" policy (20260727190000_blunt_rls_policies.sql)
-- already scopes that to owner_id = auth.uid(). Threading it through
-- update_trip() instead would change that function's signature, which is a
-- REVOKE/GRANT pair, a docs row, and the RPC_ARGS map in
-- tests/api/permissions.spec.ts — all to carry one integer that has nothing to
-- do with the date-range logic update_trip exists for.
-- ==============================================================================

ALTER TABLE trips
    ADD COLUMN budget_cents BIGINT
    CHECK (budget_cents IS NULL OR budget_cents > 0);

COMMENT ON COLUMN trips.budget_cents IS
    'What the group means to spend, in integer hundredths of trips.currency. NULL means nobody has set one; 0 is refused because it is indistinguishable from "unset" on screen but behaves like "always overspent".';
