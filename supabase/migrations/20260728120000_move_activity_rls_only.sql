-- ==============================================================================
-- move_activity stops calling into the private schema
-- Architecture Document: 03-Architecture.md §5.0, §13 (build step 6)
-- ==============================================================================
--
-- The drag client (UC-18) was the first caller this function ever had, and it
-- failed on every drop:
--
--     permission denied for schema private   (42501)
--
-- move_activity is SECURITY INVOKER on purpose — §13 says the non-definer RPCs
-- "exist for atomicity, not privilege, and RLS still applies inside them". But
-- it called private.day_trip_id() for its cross-trip guard, and `authenticated`
-- has no USAGE on that schema. RLS policies get away with the same call because
-- a policy expression is evaluated with the table owner's rights; a function
-- body invoked directly is not. So this never worked, and nothing caught it: no
-- UI called it, and suite E only asserts that *anon* is refused, which the
-- EXECUTE grant already does on its own.
--
-- Two ways out. Granting USAGE on private widens the surface for one guard, and
-- SECURITY DEFINER would buy the fix by giving up the RLS backstop this
-- function deliberately keeps. Neither is worth it: `days` already has a
-- members-only policy, so reading trip_id straight from it *is* the
-- authorization check, and it fails closed for a non-member.
--
-- The reason for the guard is unchanged (an activity reaches its trip only
-- through its day, so an unchecked move could hand it to another group), and so
-- is the renumbering below.

CREATE OR REPLACE FUNCTION public.move_activity(
    p_activity_id UUID,
    p_to_day_id   UUID,
    p_to_index    INTEGER
)
RETURNS VOID
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
    v_from_day_id UUID;
    v_from_trip_id UUID;
    v_to_trip_id UUID;
BEGIN
    SELECT day_id INTO v_from_day_id
    FROM public.activities
    WHERE id = p_activity_id;

    -- A non-member sees no rows here at all, so this is also the deny path.
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Activity not found';
    END IF;

    -- Both lookups go through RLS on `days`. A hidden row reads as NULL, which
    -- is why each one is checked separately: comparing two NULLs would let an
    -- invisible day pass a guard it should fail.
    SELECT trip_id INTO v_from_trip_id FROM public.days WHERE id = v_from_day_id;
    IF v_from_trip_id IS NULL THEN
        RAISE EXCEPTION 'Day not found';
    END IF;

    SELECT trip_id INTO v_to_trip_id FROM public.days WHERE id = p_to_day_id;
    IF v_to_trip_id IS NULL THEN
        RAISE EXCEPTION 'Day not found';
    END IF;

    IF v_from_trip_id IS DISTINCT FROM v_to_trip_id THEN
        RAISE EXCEPTION 'An activity cannot move to a different trip';
    END IF;

    UPDATE public.activities
    SET day_id = p_to_day_id
    WHERE id = p_activity_id;

    -- Renumber the destination day. The moved card is pulled out of the
    -- ordering and re-inserted at p_to_index by the sort key below: everything
    -- gets an integer position, the moved one gets p_to_index - 0.5 so it lands
    -- between its new neighbours, then row_number() flattens it all back.
    --
    -- frontend/lib/timeline/reorder.ts computes the same result in the browser
    -- so a drop can paint before this runs. The ORDER BY here and
    -- compareActivities() there are one ordering described twice — change both.
    WITH ordered AS (
        SELECT id,
               ROW_NUMBER() OVER (
                   ORDER BY start_time ASC NULLS LAST, sort_order, created_at
               ) - 1 AS position
        FROM public.activities
        WHERE day_id = p_to_day_id
          AND id <> p_activity_id
    ),
    placed AS (
        SELECT id, position::NUMERIC AS sort_key FROM ordered
        UNION ALL
        SELECT p_activity_id, GREATEST(p_to_index, 0)::NUMERIC - 0.5
    ),
    renumbered AS (
        SELECT id, (ROW_NUMBER() OVER (ORDER BY sort_key) - 1)::INTEGER AS new_order
        FROM placed
    )
    UPDATE public.activities a
    SET sort_order = r.new_order
    FROM renumbered r
    WHERE a.id = r.id
      AND a.sort_order IS DISTINCT FROM r.new_order;
END;
$$;

-- CREATE OR REPLACE keeps the existing grants, but restate them so this file
-- reads as the whole truth about who may call it.
REVOKE EXECUTE ON FUNCTION public.move_activity(UUID, UUID, INTEGER) FROM anon, public;
GRANT EXECUTE ON FUNCTION public.move_activity(UUID, UUID, INTEGER) TO authenticated;
