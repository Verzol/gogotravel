-- ==============================================================================
-- Phase 2c: settling up for real — recorded transfers, estimates, deposits
-- Architecture Document: 03-Architecture.md (§6.3 split & settlement, §5.0)
-- ==============================================================================
--
-- F6 could work out who owed whom and could not record that anybody had ever
-- paid. The settlement list is recomputed from the rows on every read, so
-- handing somebody cash changed nothing on screen: the same suggestion was
-- still there the next morning, and the group had no way to tell a transfer
-- that had happened from one that had not. That is the hole this closes.
--
-- The shape is the one the fund already proved. A settlement is not a new kind
-- of arithmetic: "A paid B 60" is one more pair of entries in the balance map,
-- and calculateSettlements needs no changes at all — a debt that has been paid
-- simply stops showing up, because the balances it came from have moved. The
-- same greedy pass, the same invariants, one more source of entries.
--
-- Two smaller things ride along because they touch the same screen and the
-- same read:
--
--   * `expenses.estimated_cents` — what a draft is expected to cost, so a plan
--     can carry a number without pretending money has moved.
--   * `trips.deposit_per_head_cents` — what each person is meant to put into
--     the fund before the trip. The question before leaving is not who owes
--     whom, it is who has paid their share of the deposit.
--
-- And `payment_details`, which is the first genuinely sensitive data in the
-- product and is therefore a table of its own rather than three columns on
-- `users`. See the note above its policies.

-- ==============================================================================
-- 1. SETTLEMENTS
-- ==============================================================================
--
-- Either end may be the common fund, because the end-of-trip refund is a real
-- transfer that people want to tick off: the fund owes the person who put too
-- much in, and somebody hands it back. The fund has no row in `users`, so the
-- pair of columns per side is the same idiom expenses.paid_from established —
-- an explicit party, plus a user id that is NULL exactly when the party is the
-- fund. Overloading a NULL user id to mean "the fund" would be free today and
-- unrecoverable later, for the same reason it was rejected there.
--
-- Amounts are integer hundredths, like every other money column here.
CREATE TABLE settlements (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    trip_id UUID NOT NULL REFERENCES trips(id) ON DELETE CASCADE,

    -- Who handed the money over.
    from_party TEXT NOT NULL CHECK (from_party IN ('member', 'fund')),
    from_user_id UUID REFERENCES users(id) ON DELETE CASCADE,

    -- Who received it.
    to_party TEXT NOT NULL CHECK (to_party IN ('member', 'fund')),
    to_user_id UUID REFERENCES users(id) ON DELETE CASCADE,

    amount_cents BIGINT NOT NULL CHECK (amount_cents > 0),
    -- Copied from trips.currency at write time, like expenses.currency, for the
    -- same reason: money that has already been settled must not change meaning
    -- when the trip's currency question is reopened.
    currency TEXT NOT NULL,
    note TEXT,
    settled_on DATE,

    created_by UUID REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    -- The party column and the id column always agree.
    CONSTRAINT settlements_from_shape
        CHECK ((from_party = 'member') = (from_user_id IS NOT NULL)),
    CONSTRAINT settlements_to_shape
        CHECK ((to_party = 'member') = (to_user_id IS NOT NULL)),
    -- The fund paying itself is not a transfer, and neither is a person paying
    -- themselves. Both would net to nothing and both are almost certainly a
    -- mis-click rather than an intention.
    CONSTRAINT settlements_two_sides
        CHECK (from_party <> to_party OR from_user_id IS DISTINCT FROM to_user_id)
);

CREATE INDEX idx_settlements_trip_id ON settlements(trip_id);
CREATE INDEX idx_settlements_from_user_id ON settlements(from_user_id);
CREATE INDEX idx_settlements_to_user_id ON settlements(to_user_id);

CREATE TRIGGER set_settlements_updated_at BEFORE UPDATE ON settlements
    FOR EACH ROW EXECUTE FUNCTION extensions.moddatetime(updated_at);

ALTER TABLE settlements ENABLE ROW LEVEL SECURITY;

-- Blunt and member-only, like every policy since 20260727190000. Who may
-- record or unrecord a transfer is a product rule and lives in
-- app/actions/settlements.ts — the short version is that either end of a
-- transfer may say it happened, because both of them were there.
CREATE POLICY "Members read settlements" ON settlements
    FOR SELECT TO authenticated
    USING (private.is_trip_member(trip_id));
CREATE POLICY "Members write settlements" ON settlements
    FOR ALL TO authenticated
    USING (private.is_trip_member(trip_id))
    WITH CHECK (private.is_trip_member(trip_id));

-- ==============================================================================
-- 2. PAYMENT DETAILS
-- ==============================================================================
--
-- A bank code and an account number, so the app can draw the QR that ends the
-- transfer instead of everyone retyping digits off a screenshot.
--
-- NOT three columns on `users`. That table's SELECT policy is `USING (true)`
-- for every authenticated role — deliberately, so a roster can render — and an
-- account number under that policy would be readable by every account in the
-- product rather than by the handful of people who might owe you money. So:
-- its own table, and its own policy built on private.shares_trip_with, the
-- helper 20260727190000 introduced when exactly this problem was found with
-- email addresses.
--
-- An account number is not a secret the way a password is; it is printed on
-- invoices. It is still not roster-wide public, and it is certainly not
-- product-wide public. Sharing a trip is the narrowest gate that still lets
-- the feature work.
--
-- Opt-in by absence: no row means no QR, and no nagging.
CREATE TABLE payment_details (
    user_id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    -- The bank's 6-digit BIN as NAPAS assigns it — Vietcombank is '970436',
    -- not 'VCB'. This value goes straight into the QR payload, so it is the
    -- identifier the format wants rather than the one a person would say.
    --
    -- Free text rather than an enum or a lookup table: NAPAS adds banks without
    -- asking us, and a wrong BIN produces a code a banking app refuses, which
    -- is a visible failure rather than a silent one. lib/budget/vietqr.ts keeps
    -- a short list of the common ones for the dropdown and nothing more.
    bank_code TEXT NOT NULL,
    account_number TEXT NOT NULL,
    -- Shown beside the QR so the payer can check the name before confirming.
    account_holder TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TRIGGER set_payment_details_updated_at BEFORE UPDATE ON payment_details
    FOR EACH ROW EXECUTE FUNCTION extensions.moddatetime(updated_at);

ALTER TABLE payment_details ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Trip co-members read payment details" ON payment_details
    FOR SELECT TO authenticated
    USING (user_id = auth.uid() OR private.shares_trip_with(user_id));

-- Writing is yours alone. There is no organizer override on purpose: nobody
-- should be able to put an account number under somebody else's name.
CREATE POLICY "Own payment details insert" ON payment_details
    FOR INSERT TO authenticated
    WITH CHECK (user_id = auth.uid());
CREATE POLICY "Own payment details update" ON payment_details
    FOR UPDATE TO authenticated
    USING (user_id = auth.uid())
    WITH CHECK (user_id = auth.uid());
CREATE POLICY "Own payment details delete" ON payment_details
    FOR DELETE TO authenticated
    USING (user_id = auth.uid());

-- ==============================================================================
-- 3. ESTIMATES
-- ==============================================================================
--
-- What a draft is expected to cost. Separate from amount_cents rather than
-- reusing it, because the whole point of the draft state is that no money has
-- moved: filling in amount_cents is a claim about the past, and an estimate is
-- a claim about the future.
--
-- It changes nothing about what counts as being in the ledger. `inLedger` in
-- lib/budget/ledger.ts, `sharesFor` in app/actions/expenses.ts and the
-- expense_shares_add_up trigger all still key on amount_cents and the paying
-- side, and all three must keep agreeing — an estimate must never produce a
-- share, or the balances stop summing to zero.
ALTER TABLE expenses
    ADD COLUMN estimated_cents BIGINT
    CHECK (estimated_cents IS NULL OR estimated_cents > 0);

-- ==============================================================================
-- 4. DEPOSIT TARGET
-- ==============================================================================
--
-- What each person is meant to put into the fund before the trip. Per head
-- rather than a total, because that is the number people are actually asked
-- for, and because a total would have to be divided by a headcount that keeps
-- changing while people are still joining.
--
-- Nullable, and NULL is not zero: no target means the roster shows no deposit
-- column at all, which is different from a deposit of nothing. Same rule as
-- trips.budget_cents in 20260805110000.
--
-- No new RPC. Threading this through update_trip() would change that
-- signature, and the cost of doing so is written up on the budget column it
-- sits beside: a REVOKE/GRANT pair, a row in 03-Architecture.md §9 and an
-- RPC_ARGS entry in the permission specs.
ALTER TABLE trips
    ADD COLUMN deposit_per_head_cents BIGINT
    CHECK (deposit_per_head_cents IS NULL OR deposit_per_head_cents > 0);
