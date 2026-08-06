-- ==============================================================================
-- Phase 2: Expenses and shares (F6 / UC-22 to UC-26)
-- Architecture Document: 03-Architecture.md (§6.3 split & settlement, §5.0)
-- ==============================================================================
--
-- Two tables. An `expense` is one payment somebody made; `expense_shares` is
-- who owed what part of it. Balances and settlement are derived, never stored:
-- balance = Σ paid − Σ owed, and lib/settlement.ts turns that into a list of
-- transfers. A stored balance would be a second copy of a number the rows
-- already answer, and it would drift the first time a row changed.
--
-- Money references `users`, not `trip_members` — the note in
-- app/actions/members.ts:92 has been promising this since Phase 1. Removing
-- somebody from a trip must not delete what they paid for, or everyone else's
-- balance silently changes.
--
-- Amounts are integer hundredths of the currency unit, never floats.
-- `amount / n` on a float is how a split stops summing to the amount. The
-- split arithmetic and its rounding rule live in lib/settlement.ts; what this
-- file enforces is only the invariant that shares add up, because that has to
-- hold even for a caller that skips the server action entirely.
--
-- KNOWN LIMIT, on purpose: "hundredths" is wrong for a zero-decimal currency
-- like VND, where a three-way split leaves remainders in hundredths of a dong
-- that nobody can pay. It is recorded rather than solved, because the currency
-- question itself is deferred (see the Scope row "Single currency per trip").
-- Reopening that is where a per-currency exponent belongs.

-- ==============================================================================
-- TABLES
-- ==============================================================================

-- 1. EXPENSES
-- activity_id is optional and ON DELETE SET NULL: deleting "Dinner at Bun Bo"
-- from the timeline must not delete the fact that someone paid for it. That
-- promise is already written into the UC-16 row of 03-Architecture.md §9.
CREATE TABLE expenses (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    trip_id UUID NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
    activity_id UUID REFERENCES activities(id) ON DELETE SET NULL,
    -- Who actually paid. Distinct from created_by: one person often logs what
    -- another one paid for, and the balance follows the payer.
    payer_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_by UUID REFERENCES users(id) ON DELETE SET NULL,
    description TEXT NOT NULL,
    amount_cents BIGINT NOT NULL CHECK (amount_cents > 0),
    -- Copied from trips.currency when the row is written, not read through a
    -- join. One currency per trip is today's rule, and when that is reopened
    -- the fix is an FX rate column beside this one rather than a migration
    -- over money that has already been split.
    currency TEXT NOT NULL,
    split_type TEXT NOT NULL CHECK (split_type IN ('equal', 'subset', 'custom')),
    spent_on DATE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. EXPENSE SHARES
-- One row per person who owed part of this expense. A share of 0 is legal and
-- meaningful — "counted in, owes nothing this time" is a different statement
-- from having no row at all.
CREATE TABLE expense_shares (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    expense_id UUID NOT NULL REFERENCES expenses(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    amount_cents BIGINT NOT NULL CHECK (amount_cents >= 0),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (expense_id, user_id)
);

-- ==============================================================================
-- INDEXES
-- ==============================================================================
CREATE INDEX idx_expenses_trip_id ON expenses(trip_id);
CREATE INDEX idx_expenses_activity_id ON expenses(activity_id);
CREATE INDEX idx_expenses_payer_id ON expenses(payer_id);
CREATE INDEX idx_expense_shares_expense_id ON expense_shares(expense_id);
CREATE INDEX idx_expense_shares_user_id ON expense_shares(user_id);

-- ==============================================================================
-- updated_at TRIGGER
-- ==============================================================================
CREATE TRIGGER set_expenses_updated_at BEFORE UPDATE ON expenses
    FOR EACH ROW EXECUTE FUNCTION extensions.moddatetime(updated_at);

-- ==============================================================================
-- RLS HELPER
-- The shares table has no trip_id of its own, so its policies reach the trip
-- through the expense. Same shape as private.day_trip_id from the spine, and
-- preferred over a denormalised column for the same reason: a column would be
-- one more thing that can disagree with itself.
-- ==============================================================================
CREATE FUNCTION private.expense_trip_id(p_expense_id UUID)
RETURNS UUID
LANGUAGE sql SECURITY DEFINER STABLE SET search_path = ''
AS $$
    SELECT trip_id FROM public.expenses WHERE id = p_expense_id;
$$;

-- ==============================================================================
-- CONSISTENCY TRIGGER: trip_id always agrees with activity_id when one is set
--
-- Without this, a client could file an expense against someone else's trip by
-- posting a trip_id it is a member of and an activity_id it is not. Same hole
-- and the same fix as activities_sync_trip_id (20260729090000); §5 of the
-- architecture doc names this table as needing the treatment.
-- Deliberately silent when activity_id is NULL: a trip-level expense has no
-- activity to be checked against, and trip_id is the only fact left.
-- ==============================================================================
CREATE FUNCTION private.sync_expense_trip_id()
RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
    NEW.trip_id := (SELECT trip_id FROM public.activities WHERE id = NEW.activity_id);
    RETURN NEW;
END;
$$;

CREATE TRIGGER expenses_sync_trip_id
    BEFORE INSERT OR UPDATE OF activity_id ON expenses
    FOR EACH ROW
    WHEN (NEW.activity_id IS NOT NULL)
    EXECUTE FUNCTION private.sync_expense_trip_id();

-- ==============================================================================
-- ROW LEVEL SECURITY POLICIES
--
-- Blunt and member-only, per 20260727190000_blunt_rls_policies.sql (§5.0).
-- "Only the payer or the organizer may edit an expense" is UC-24 and lives in
-- app/actions/expenses.ts, where it can be explained to a person in a sentence.
-- Logging an expense is deliberately open to viewers too (UC-22): a viewer who
-- paid for lunch is still owed for it.
-- ==============================================================================
ALTER TABLE expenses ENABLE ROW LEVEL SECURITY;
ALTER TABLE expense_shares ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Members read expenses" ON expenses
    FOR SELECT TO authenticated
    USING (private.is_trip_member(trip_id));
CREATE POLICY "Members write expenses" ON expenses
    FOR ALL TO authenticated
    USING (private.is_trip_member(trip_id))
    WITH CHECK (private.is_trip_member(trip_id));

CREATE POLICY "Members read expense shares" ON expense_shares
    FOR SELECT TO authenticated
    USING (private.is_trip_member(private.expense_trip_id(expense_id)));
CREATE POLICY "Members write expense shares" ON expense_shares
    FOR ALL TO authenticated
    USING (private.is_trip_member(private.expense_trip_id(expense_id)))
    WITH CHECK (private.is_trip_member(private.expense_trip_id(expense_id)));

-- ==============================================================================
-- SHARE VALIDATION
--
-- SUPERSEDED by 20260804100000_expense_shares_add_up.sql, which is where to
-- read about this. Two things are wrong below and both are left standing so
-- the correction has something to point at: calling a private.* function from
-- a SECURITY INVOKER RPC fails outright with 42501, because `authenticated`
-- has no USAGE on that schema; and validating inside the RPC does not bind a
-- caller who writes to expense_shares directly through PostgREST, which
-- TC-E17 says is possible by design. The rule now lives in a deferred
-- constraint trigger and this function is dropped.
-- ==============================================================================
CREATE FUNCTION private.assert_shares_valid(p_expense_id UUID, p_shares JSONB)
RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
    v_expense   RECORD;
    v_sum       BIGINT;
    v_count     INTEGER;
    v_outsiders INTEGER;
BEGIN
    SELECT trip_id, amount_cents INTO v_expense
    FROM public.expenses WHERE id = p_expense_id;

    SELECT COUNT(*), COALESCE(SUM((s->>'amount_cents')::BIGINT), 0)
      INTO v_count, v_sum
    FROM jsonb_array_elements(p_shares) AS s;

    IF v_count = 0 THEN
        RAISE EXCEPTION 'An expense needs at least one person to split it between';
    END IF;

    IF v_sum <> v_expense.amount_cents THEN
        RAISE EXCEPTION 'The shares add up to % but the expense is %',
            v_sum, v_expense.amount_cents;
    END IF;

    -- Splitting a bill with somebody who is not on the trip would put a balance
    -- on a person no screen can show and nobody can settle with.
    SELECT COUNT(*) INTO v_outsiders
    FROM jsonb_array_elements(p_shares) AS s
    WHERE NOT EXISTS (
        SELECT 1 FROM public.trip_members m
        WHERE m.trip_id = v_expense.trip_id
          AND m.user_id = (s->>'user_id')::UUID
    );

    IF v_outsiders > 0 THEN
        RAISE EXCEPTION 'Everyone in a split has to be on the trip';
    END IF;
END;
$$;

-- ==============================================================================
-- CREATE EXPENSE (UC-22, UC-23)
-- Expense + its shares in one transaction. Separate PostgREST calls would leave
-- an expense with no shares behind whenever the second one failed, and an
-- expense with no shares is money owed by nobody.
--
-- SECURITY INVOKER, like every RPC here except preview_invite: RLS still
-- applies inside, so the function buys atomicity rather than privilege.
-- ==============================================================================
CREATE FUNCTION public.create_expense(
    p_trip_id      UUID,
    p_description  TEXT,
    p_amount_cents BIGINT,
    p_currency     TEXT,
    p_split_type   TEXT,
    p_payer_id     UUID,
    p_shares       JSONB,
    p_activity_id  UUID DEFAULT NULL,
    p_spent_on     DATE DEFAULT NULL
)
RETURNS UUID
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
    v_expense_id UUID;
BEGIN
    IF (SELECT auth.uid()) IS NULL THEN
        RAISE EXCEPTION 'Must be signed in to log an expense';
    END IF;

    INSERT INTO public.expenses (
        trip_id, activity_id, payer_id, created_by,
        description, amount_cents, currency, split_type, spent_on
    )
    VALUES (
        p_trip_id, p_activity_id, p_payer_id, (SELECT auth.uid()),
        p_description, p_amount_cents, p_currency, p_split_type, p_spent_on
    )
    RETURNING id INTO v_expense_id;

    PERFORM private.assert_shares_valid(v_expense_id, p_shares);

    INSERT INTO public.expense_shares (expense_id, user_id, amount_cents)
    SELECT v_expense_id, (s->>'user_id')::UUID, (s->>'amount_cents')::BIGINT
    FROM jsonb_array_elements(p_shares) AS s;

    RETURN v_expense_id;
END;
$$;

-- ==============================================================================
-- UPDATE EXPENSE (UC-24)
-- Shares are replaced wholesale rather than diffed. Changing the amount or the
-- participants recomputes every share anyway, so a diff would be more code
-- reaching the same rows.
--
-- Who is allowed to call this — the payer or the organizer — is decided in
-- app/actions/expenses.ts. RLS here answers only "are you on this trip".
-- ==============================================================================
CREATE FUNCTION public.update_expense(
    p_expense_id   UUID,
    p_description  TEXT,
    p_amount_cents BIGINT,
    p_split_type   TEXT,
    p_payer_id     UUID,
    p_shares       JSONB,
    p_activity_id  UUID DEFAULT NULL,
    p_spent_on     DATE DEFAULT NULL
)
RETURNS VOID
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
    IF (SELECT auth.uid()) IS NULL THEN
        RAISE EXCEPTION 'Must be signed in to change an expense';
    END IF;

    UPDATE public.expenses
    SET description  = p_description,
        amount_cents = p_amount_cents,
        split_type   = p_split_type,
        payer_id     = p_payer_id,
        activity_id  = p_activity_id,
        spent_on     = p_spent_on
    WHERE id = p_expense_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'That expense no longer exists';
    END IF;

    -- After the UPDATE, so the sum is checked against the new amount.
    PERFORM private.assert_shares_valid(p_expense_id, p_shares);

    DELETE FROM public.expense_shares WHERE expense_id = p_expense_id;

    INSERT INTO public.expense_shares (expense_id, user_id, amount_cents)
    SELECT p_expense_id, (s->>'user_id')::UUID, (s->>'amount_cents')::BIGINT
    FROM jsonb_array_elements(p_shares) AS s;
END;
$$;

-- ==============================================================================
-- EXECUTE GRANTS
-- ==============================================================================
REVOKE EXECUTE ON FUNCTION public.create_expense(UUID, TEXT, BIGINT, TEXT, TEXT, UUID, JSONB, UUID, DATE) FROM anon, public;
GRANT  EXECUTE ON FUNCTION public.create_expense(UUID, TEXT, BIGINT, TEXT, TEXT, UUID, JSONB, UUID, DATE) TO authenticated;

REVOKE EXECUTE ON FUNCTION public.update_expense(UUID, TEXT, BIGINT, TEXT, UUID, JSONB, UUID, DATE) FROM anon, public;
GRANT  EXECUTE ON FUNCTION public.update_expense(UUID, TEXT, BIGINT, TEXT, UUID, JSONB, UUID, DATE) TO authenticated;
