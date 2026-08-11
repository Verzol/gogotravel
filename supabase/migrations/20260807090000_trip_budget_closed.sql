-- ==============================================================================
-- Phase 2d — closing the book
-- Architecture Document: 03-Architecture.md (§5 triggers, §6.3)
-- ==============================================================================
--
-- The end of a trip's money is a real event and the screen had no way to say it
-- had happened. Everyone transfers what the settlement list asked for, ticks it
-- off, and then the page goes on offering an "Add to fund" box and a quick-add
-- line forever — so the one state everybody wants ("done, nobody touch it") was
-- the one state the product could not represent.
--
-- **A nullable timestamp on trips, not a status column and not a table.** There
-- are exactly two states and one of them is the absence of the other, so a
-- boolean would carry less (`when` is worth having and free) and an enum would
-- invite a third state nobody has asked for. A trip has one budget, set once,
-- and every reader that wants this is already holding the trip row.
--
-- **No new policy.** Writing it is a plain UPDATE on trips, and the existing
-- "Owner writes the trip" policy (20260727190000_blunt_rls_policies.sql) already
-- scopes that to owner_id = auth.uid(). Same argument as budget_cents in
-- 20260805110000_trip_budget.sql: threading it through update_trip() would cost
-- a REVOKE/GRANT pair, a docs row and an RPC_ARGS entry for one nullable column
-- that has nothing to do with the date-range logic that function exists for.
--
-- **The lock is a trigger as well as a server action.** The action is the
-- readable rule and the one that produces a sentence, per §5.0. But TC-E17 says
-- a member writing straight to PostgREST is possible by design, and a lock a
-- direct write walks through is not a lock — the same argument that moved "the
-- shares add up" out of create_expense and into a constraint trigger
-- (20260804100000). Product rules live in the action; things that must hold for
-- every writer live here.
-- ==============================================================================

ALTER TABLE trips ADD COLUMN budget_closed_at TIMESTAMPTZ;

COMMENT ON COLUMN trips.budget_closed_at IS
    'When the group agreed the money was finished. NULL means the book is open, which is every trip until somebody says otherwise. Closing is reversible: reopening sets this back to NULL and nothing was archived or deleted in between.';

-- ==============================================================================
-- THE LOCK
--
-- One function for all four tables, reached through TG_TABLE_NAME, because the
-- question is identical every time — "is this trip's book still open" — and only
-- the route to the trip id differs. expense_shares is the one that has to go via
-- its parent; the other three carry trip_id themselves.
--
-- BEFORE and per-row rather than a deferred constraint: there is no half-written
-- state to tolerate here. Either the book is open when the statement runs or the
-- statement should not run.
-- ==============================================================================
CREATE FUNCTION private.assert_budget_open()
RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
    v_trip_id UUID;
    v_closed  TIMESTAMPTZ;
BEGIN
    IF TG_TABLE_NAME = 'expense_shares' THEN
        SELECT e.trip_id INTO v_trip_id
        FROM public.expenses e
        WHERE e.id = CASE WHEN TG_OP = 'DELETE' THEN OLD.expense_id ELSE NEW.expense_id END;

        -- The parent expense has already gone, which means this is the cascade
        -- cleaning up after it rather than somebody editing a closed book.
        IF NOT FOUND THEN
            IF TG_OP = 'DELETE' THEN RETURN OLD; ELSE RETURN NEW; END IF;
        END IF;
    ELSIF TG_OP = 'DELETE' THEN
        v_trip_id := OLD.trip_id;
    ELSE
        v_trip_id := NEW.trip_id;
    END IF;

    SELECT t.budget_closed_at INTO v_closed
    FROM public.trips t WHERE t.id = v_trip_id;

    -- The trip itself is being deleted and these rows are going with it. A
    -- closed book that could not be deleted would make closing a trip
    -- permanent, which is not what anybody agreed to when they ticked it off.
    IF NOT FOUND THEN
        IF TG_OP = 'DELETE' THEN RETURN OLD; ELSE RETURN NEW; END IF;
    END IF;

    IF v_closed IS NOT NULL THEN
        RAISE EXCEPTION
            'The budget for this trip was closed on %. Reopen it before changing anything.',
            v_closed::date;
    END IF;

    IF TG_OP = 'DELETE' THEN RETURN OLD; ELSE RETURN NEW; END IF;
END;
$$;

CREATE TRIGGER expenses_budget_open
    BEFORE INSERT OR UPDATE OR DELETE ON expenses
    FOR EACH ROW EXECUTE FUNCTION private.assert_budget_open();

CREATE TRIGGER expense_shares_budget_open
    BEFORE INSERT OR UPDATE OR DELETE ON expense_shares
    FOR EACH ROW EXECUTE FUNCTION private.assert_budget_open();

CREATE TRIGGER fund_contributions_budget_open
    BEFORE INSERT OR UPDATE OR DELETE ON fund_contributions
    FOR EACH ROW EXECUTE FUNCTION private.assert_budget_open();

CREATE TRIGGER settlements_budget_open
    BEFORE INSERT OR UPDATE OR DELETE ON settlements
    FOR EACH ROW EXECUTE FUNCTION private.assert_budget_open();
