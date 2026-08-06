-- ==============================================================================
-- Phase 2b: the common fund, draft expenses, and categories
-- Architecture Document: 03-Architecture.md (§6.3 split & settlement, §5.0)
-- ==============================================================================
--
-- Phase 2 modelled a bill being split: every expense had a payer, and a balance
-- was "what you paid minus what you owed". That is not how these trips actually
-- run. People pay into a common fund up front, most spending comes out of the
-- fund, and somebody occasionally fronts cash for something that came up. Who
-- fronted it is often decided *after* the fact, by whoever is holding the
-- money.
--
-- Three changes follow from that, and they are one migration because the
-- constraint that ties them together has to move once, not three times.
--
-- 1. THE FUND IS A PARTICIPANT, not a new kind of arithmetic. Paying into the
--    fund makes the fund owe you; the fund paying for dinner makes everyone owe
--    the fund. Balances still sum to zero and calculateSettlements still works
--    unchanged, because the fund is simply one more id in the balance map. What
--    falls out for free is the end-of-trip refund: leftover fund money shows up
--    as "the fund pays X back to you" without a line of code about refunds.
--
-- 2. AN EXPENSE CAN BE A DRAFT. Somebody remembers a cost before they know the
--    number, or knows the number before anyone has decided who covered it. Both
--    are real states, so `amount_cents` and `payer_id` both become nullable.
--
-- 3. CATEGORIES ARE FREE TEXT on the expense, not a table. The budget screen
--    offers a fixed starter set and whatever else this trip has already used;
--    typing a new one is all it takes to create it. A table would buy renaming,
--    ordering and colours, and cost a seed on every trip, a backfill, a foreign
--    key and a CRUD surface. If renaming is ever wanted, promoting these values
--    into a table is a backfill from the column — no data is lost by starting
--    here.
--
-- WHAT COUNTS AS "IN THE LEDGER". A draft is money that has been spent, so it
-- counts toward the trip total and toward what each person is in for on
-- average. It cannot count toward balances: a share says who *owed*, and
-- without a payer there is nobody on the other side of it, so the balances
-- would stop summing to zero and calculateSettlements would refuse the whole
-- list. The rule enforced below is therefore blunt — **an expense carries
-- shares only once it has both an amount and somebody (or the fund) on the
-- paying side.** Until then it must carry none.

-- ==============================================================================
-- 1. EXPENSES: nullable money, a paying side that may be the fund, a category
-- ==============================================================================
ALTER TABLE expenses ALTER COLUMN amount_cents DROP NOT NULL;
ALTER TABLE expenses ALTER COLUMN payer_id DROP NOT NULL;

-- The CHECK (amount_cents > 0) from 20260804090000 needs no change: NULL > 0
-- is NULL, not false, so a draft passes it and a zero still does not.

-- Which side paid. 'member' with a payer_id is somebody fronting cash;
-- 'member' with no payer_id is the draft state, nobody assigned yet; 'fund' is
-- the common pot, which is why it has no payer_id of its own.
--
-- This column exists so those last two are distinguishable. Overloading NULL
-- to mean both "from the fund" and "not decided" would be free today and
-- unrecoverable later — the rows that meant one would be indistinguishable
-- from the rows that meant the other.
ALTER TABLE expenses
    ADD COLUMN paid_from TEXT NOT NULL DEFAULT 'member'
        CHECK (paid_from IN ('member', 'fund'));

ALTER TABLE expenses
    ADD CONSTRAINT expenses_fund_has_no_payer
        CHECK (paid_from = 'member' OR payer_id IS NULL);

-- NULL means uncategorised, which is a category the screen shows like any
-- other. No CHECK on the value: the starter set lives in the frontend and a
-- trip inventing "Diving gear" must not need a migration.
ALTER TABLE expenses ADD COLUMN category TEXT;

-- ==============================================================================
-- 2. FUND CONTRIBUTIONS
--
-- Money into the pot. Not an expense: nothing was bought, and it has no shares
-- — the whole amount is owed back to one person by the fund.
--
-- No UNIQUE (trip_id, user_id). Topping the fund up mid-trip is normal, and
-- collapsing that into one editable total would lose the fact that it happened
-- twice.
-- ==============================================================================
CREATE TABLE fund_contributions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    trip_id UUID NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
    -- users, not trip_members — same reason as expenses.payer_id. Leaving the
    -- trip must not erase the fact that you put money in.
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    amount_cents BIGINT NOT NULL CHECK (amount_cents > 0),
    currency TEXT NOT NULL,
    note TEXT,
    paid_on DATE,
    created_by UUID REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_fund_contributions_trip_id ON fund_contributions(trip_id);
CREATE INDEX idx_fund_contributions_user_id ON fund_contributions(user_id);

CREATE TRIGGER set_fund_contributions_updated_at BEFORE UPDATE ON fund_contributions
    FOR EACH ROW EXECUTE FUNCTION extensions.moddatetime(updated_at);

ALTER TABLE fund_contributions ENABLE ROW LEVEL SECURITY;

-- Blunt and member-only, like every other policy since 20260727190000. "Only
-- the organizer, or you about yourself, may record a contribution" is a product
-- rule and lives in app/actions/fund.ts.
CREATE POLICY "Members read fund contributions" ON fund_contributions
    FOR SELECT TO authenticated
    USING (private.is_trip_member(trip_id));
CREATE POLICY "Members write fund contributions" ON fund_contributions
    FOR ALL TO authenticated
    USING (private.is_trip_member(trip_id))
    WITH CHECK (private.is_trip_member(trip_id));

-- ==============================================================================
-- 3. THE SHARES CONSTRAINT LEARNS ABOUT DRAFTS
--
-- Replaces the body from 20260804100000. Same two constraint triggers, same
-- deferral, one new branch: an expense that is not yet settled enough to have a
-- paying side and an amount must carry no shares at all.
--
-- Enforced here rather than in the RPC for the reason 20260804100000 already
-- records: a member can write to these tables straight through PostgREST, and
-- TC-E17 says that is by design.
-- ==============================================================================
CREATE OR REPLACE FUNCTION private.check_expense_shares()
RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
    v_expense_id UUID;
    v_expense    RECORD;
    v_sum        BIGINT;
    v_count      INTEGER;
    v_outsiders  INTEGER;
    v_in_ledger  BOOLEAN;
BEGIN
    IF TG_TABLE_NAME = 'expenses' THEN
        v_expense_id := NEW.id;
    ELSIF TG_OP = 'DELETE' THEN
        v_expense_id := OLD.expense_id;
    ELSE
        v_expense_id := NEW.expense_id;
    END IF;

    SELECT amount_cents, trip_id, payer_id, paid_from INTO v_expense
    FROM public.expenses WHERE id = v_expense_id;

    -- The expense is gone and its shares went with it by cascade. Deferred to
    -- commit, this trigger runs after both, so the row it wants to check no
    -- longer exists — and that is a legal delete, not a violation.
    IF NOT FOUND THEN
        RETURN NULL;
    END IF;

    SELECT COUNT(*), COALESCE(SUM(amount_cents), 0) INTO v_count, v_sum
    FROM public.expense_shares WHERE expense_id = v_expense_id;

    v_in_ledger := v_expense.amount_cents IS NOT NULL
        AND (v_expense.paid_from = 'fund' OR v_expense.payer_id IS NOT NULL);

    IF NOT v_in_ledger THEN
        -- A draft. It still counts toward the trip total, but a share with no
        -- payer on the other side of it is a debt owed to nobody, and it would
        -- push the trip's balances off zero.
        IF v_count > 0 THEN
            RAISE EXCEPTION
                'An expense needs an amount and someone paying before it can be split';
        END IF;
        RETURN NULL;
    END IF;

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
    FROM public.expense_shares s
    WHERE s.expense_id = v_expense_id
      AND NOT EXISTS (
          SELECT 1 FROM public.trip_members m
          WHERE m.trip_id = v_expense.trip_id AND m.user_id = s.user_id
      );

    IF v_outsiders > 0 THEN
        RAISE EXCEPTION 'Everyone in a split has to be on the trip';
    END IF;

    RETURN NULL;
END;
$$;

-- Assigning a payer is now the moment an expense joins the ledger, so the
-- watched column list has to include it — amount_cents alone would let a draft
-- gain a payer and keep its zero shares without anybody objecting.
DROP TRIGGER expenses_shares_add_up ON expenses;
CREATE CONSTRAINT TRIGGER expenses_shares_add_up
    AFTER INSERT OR UPDATE OF amount_cents, payer_id, paid_from ON expenses
    DEFERRABLE INITIALLY DEFERRED
    FOR EACH ROW EXECUTE FUNCTION private.check_expense_shares();

-- ==============================================================================
-- 4. THE RPCs TAKE THE NEW COLUMNS
--
-- Dropped and recreated rather than CREATE OR REPLACE: replacing a function
-- cannot add parameters, it defines an overload, and two create_expense
-- functions differing by argument count is exactly the ambiguity PostgREST
-- resolves by guessing.
--
-- p_amount_cents and p_payer_id are nullable now, and p_shares may be an empty
-- array — that combination is the draft. Nothing here validates it; the
-- constraint trigger above does, for every caller rather than only this one.
-- ==============================================================================
DROP FUNCTION public.create_expense(UUID, TEXT, BIGINT, TEXT, TEXT, UUID, JSONB, UUID, DATE);
DROP FUNCTION public.update_expense(UUID, TEXT, BIGINT, TEXT, UUID, JSONB, UUID, DATE);

CREATE FUNCTION public.create_expense(
    p_trip_id      UUID,
    p_description  TEXT,
    p_currency     TEXT,
    p_split_type   TEXT,
    p_paid_from    TEXT,
    p_shares       JSONB,
    p_amount_cents BIGINT DEFAULT NULL,
    p_payer_id     UUID   DEFAULT NULL,
    p_category     TEXT   DEFAULT NULL,
    p_activity_id  UUID   DEFAULT NULL,
    p_spent_on     DATE   DEFAULT NULL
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
        trip_id, activity_id, payer_id, paid_from, created_by,
        description, amount_cents, currency, split_type, category, spent_on
    )
    VALUES (
        p_trip_id, p_activity_id, p_payer_id, p_paid_from, (SELECT auth.uid()),
        p_description, p_amount_cents, p_currency, p_split_type, p_category, p_spent_on
    )
    RETURNING id INTO v_expense_id;

    INSERT INTO public.expense_shares (expense_id, user_id, amount_cents)
    SELECT v_expense_id, (s->>'user_id')::UUID, (s->>'amount_cents')::BIGINT
    FROM jsonb_array_elements(p_shares) AS s;

    RETURN v_expense_id;
END;
$$;

CREATE FUNCTION public.update_expense(
    p_expense_id   UUID,
    p_description  TEXT,
    p_split_type   TEXT,
    p_paid_from    TEXT,
    p_shares       JSONB,
    p_amount_cents BIGINT DEFAULT NULL,
    p_payer_id     UUID   DEFAULT NULL,
    p_category     TEXT   DEFAULT NULL,
    p_activity_id  UUID   DEFAULT NULL,
    p_spent_on     DATE   DEFAULT NULL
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
        paid_from    = p_paid_from,
        category     = p_category,
        activity_id  = p_activity_id,
        spent_on     = p_spent_on
    WHERE id = p_expense_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'That expense no longer exists';
    END IF;

    -- Replaced wholesale rather than diffed: a new amount recomputes every
    -- share anyway. Both statements are inside one transaction, so the shares
    -- are briefly empty — which is exactly why the constraint is deferred.
    DELETE FROM public.expense_shares WHERE expense_id = p_expense_id;

    INSERT INTO public.expense_shares (expense_id, user_id, amount_cents)
    SELECT p_expense_id, (s->>'user_id')::UUID, (s->>'amount_cents')::BIGINT
    FROM jsonb_array_elements(p_shares) AS s;
END;
$$;

-- ==============================================================================
-- EXECUTE GRANTS
-- ==============================================================================
REVOKE EXECUTE ON FUNCTION public.create_expense(UUID, TEXT, TEXT, TEXT, TEXT, JSONB, BIGINT, UUID, TEXT, UUID, DATE) FROM anon, public;
GRANT  EXECUTE ON FUNCTION public.create_expense(UUID, TEXT, TEXT, TEXT, TEXT, JSONB, BIGINT, UUID, TEXT, UUID, DATE) TO authenticated;

REVOKE EXECUTE ON FUNCTION public.update_expense(UUID, TEXT, TEXT, TEXT, JSONB, BIGINT, UUID, TEXT, UUID, DATE) FROM anon, public;
GRANT  EXECUTE ON FUNCTION public.update_expense(UUID, TEXT, TEXT, TEXT, JSONB, BIGINT, UUID, TEXT, UUID, DATE) TO authenticated;
