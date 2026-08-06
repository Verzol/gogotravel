-- ==============================================================================
-- Phase 2 fix: "the shares add up" becomes a constraint, not an RPC step
-- Architecture Document: 03-Architecture.md (§5 triggers, §6.3)
-- ==============================================================================
--
-- 20260804090000 validated shares by calling private.assert_shares_valid() from
-- inside create_expense/update_expense. That was wrong twice over.
--
-- It did not run. Those RPCs are SECURITY INVOKER on purpose — they buy
-- atomicity, not privilege — so the call happened as `authenticated`, which has
-- no USAGE on the private schema. Every attempt to log an expense came back
-- 42501 "permission denied for schema private". The existing helpers do not hit
-- this because they are only ever named inside RLS policy expressions, which
-- are evaluated in the policy's own context rather than the caller's.
--
-- And it was in the wrong place regardless. The comment claimed it held even
-- for a caller that skipped the server action, but a member writing straight to
-- expense_shares through PostgREST never enters the RPC at all — TC-E17 exists
-- precisely to say those direct writes are possible by design. A rule enforced
-- only on one path is not enforced.
--
-- So it moves to a DEFERRABLE constraint trigger, checked at COMMIT. Deferral
-- is what makes it expressible: an expense and its shares arrive as separate
-- statements, and any per-statement check would fire while the row set is
-- legitimately half-written. At commit there is only the finished state, and it
-- has to balance whoever wrote it.

-- ==============================================================================
-- THE CHECK
-- One function for both tables. It is reached through TG_TABLE_NAME rather than
-- split in two because the question is identical either way — "does this
-- expense balance now" — and only the route to the expense id differs.
-- ==============================================================================
CREATE FUNCTION private.check_expense_shares()
RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
    v_expense_id UUID;
    v_expense    RECORD;
    v_sum        BIGINT;
    v_count      INTEGER;
    v_outsiders  INTEGER;
BEGIN
    IF TG_TABLE_NAME = 'expenses' THEN
        v_expense_id := NEW.id;
    ELSIF TG_OP = 'DELETE' THEN
        v_expense_id := OLD.expense_id;
    ELSE
        v_expense_id := NEW.expense_id;
    END IF;

    SELECT amount_cents, trip_id INTO v_expense
    FROM public.expenses WHERE id = v_expense_id;

    -- The expense itself was deleted and took its shares with it through the
    -- cascade. There is nothing left to balance, and demanding that it balance
    -- would make an expense impossible to delete.
    IF NOT FOUND THEN
        RETURN NULL;
    END IF;

    SELECT COUNT(*), COALESCE(SUM(amount_cents), 0) INTO v_count, v_sum
    FROM public.expense_shares WHERE expense_id = v_expense_id;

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

CREATE CONSTRAINT TRIGGER expense_shares_add_up
    AFTER INSERT OR UPDATE OR DELETE ON expense_shares
    DEFERRABLE INITIALLY DEFERRED
    FOR EACH ROW EXECUTE FUNCTION private.check_expense_shares();

-- Changing the amount without changing the shares breaks the same rule from
-- the other side, so the expense row is watched too — but only for the column
-- that can break it. Renaming an expense should not re-run this.
CREATE CONSTRAINT TRIGGER expenses_shares_add_up
    AFTER INSERT OR UPDATE OF amount_cents ON expenses
    DEFERRABLE INITIALLY DEFERRED
    FOR EACH ROW EXECUTE FUNCTION private.check_expense_shares();

-- ==============================================================================
-- The RPCs stop validating, because the constraint now does
-- ==============================================================================
CREATE OR REPLACE FUNCTION public.create_expense(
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

    INSERT INTO public.expense_shares (expense_id, user_id, amount_cents)
    SELECT v_expense_id, (s->>'user_id')::UUID, (s->>'amount_cents')::BIGINT
    FROM jsonb_array_elements(p_shares) AS s;

    RETURN v_expense_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.update_expense(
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

    -- Replaced wholesale rather than diffed: a new amount recomputes every
    -- share anyway. Both statements are inside one transaction, so the shares
    -- are briefly empty — which is exactly why the constraint is deferred.
    DELETE FROM public.expense_shares WHERE expense_id = p_expense_id;

    INSERT INTO public.expense_shares (expense_id, user_id, amount_cents)
    SELECT p_expense_id, (s->>'user_id')::UUID, (s->>'amount_cents')::BIGINT
    FROM jsonb_array_elements(p_shares) AS s;
END;
$$;

DROP FUNCTION private.assert_shares_valid(UUID, JSONB);
