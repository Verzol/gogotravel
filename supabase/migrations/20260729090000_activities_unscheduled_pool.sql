-- ==============================================================================
-- Unscheduled activity pool
-- Architecture Document: 03-Architecture.md §5.0
-- ==============================================================================
--
-- An Activity used to reach its trip only through day_id (NOT NULL), so an idea
-- could not exist before someone picked a date for it. This adds a direct
-- trip_id column and drops the day_id NOT NULL, so an activity can sit in a
-- trip-wide pool (day_id IS NULL) until it is dragged onto a Day.
--
-- trip_id becomes the source of truth for RLS and for move_activity; day_id is
-- now just "which day, if any". The sync trigger below keeps the two from
-- drifting apart when a real day is set — it is intentionally silent when
-- day_id is cleared back to NULL, because trip_id is the only fact left at
-- that point and must not be touched.

ALTER TABLE activities ADD COLUMN trip_id UUID REFERENCES trips(id) ON DELETE CASCADE;

UPDATE activities a
SET trip_id = d.trip_id
FROM days d
WHERE a.day_id = d.id;

ALTER TABLE activities ALTER COLUMN trip_id SET NOT NULL;
ALTER TABLE activities ALTER COLUMN day_id DROP NOT NULL;

CREATE INDEX idx_activities_trip_id ON activities(trip_id);

-- ==============================================================================
-- CONSISTENCY TRIGGER: trip_id always agrees with day_id when a day is set
-- ==============================================================================
CREATE FUNCTION private.sync_activity_trip_id()
RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
    NEW.trip_id := (SELECT trip_id FROM public.days WHERE id = NEW.day_id);
    RETURN NEW;
END;
$$;

CREATE TRIGGER activities_sync_trip_id
    BEFORE INSERT OR UPDATE OF day_id ON activities
    FOR EACH ROW
    WHEN (NEW.day_id IS NOT NULL)
    EXECUTE FUNCTION private.sync_activity_trip_id();

-- ==============================================================================
-- RLS: key off trip_id directly, so a pool activity (day_id NULL) is still
-- scoped to its trip. Matches the blunt, member-only model from
-- 20260727190000_blunt_rls_policies.sql (§5.0) — role checks live in
-- app/actions/activities.ts, not here.
-- ==============================================================================
DROP POLICY "Members read activities" ON activities;
DROP POLICY "Members write activities" ON activities;

CREATE POLICY "Members read activities" ON activities
    FOR SELECT TO authenticated
    USING (private.is_trip_member(trip_id));
CREATE POLICY "Members write activities" ON activities
    FOR ALL TO authenticated
    USING (private.is_trip_member(trip_id))
    WITH CHECK (private.is_trip_member(trip_id));

-- ==============================================================================
-- move_activity: p_to_day_id becomes nullable (drop into / out of the pool).
-- Same 3-arg signature, so callers and the suite E RPC_ARGS fixture are
-- unaffected.
-- ==============================================================================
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
    v_from_trip_id UUID;
    v_to_trip_id   UUID;
BEGIN
    -- trip_id now lives on the row itself, so this works whether the activity
    -- is currently on a day or already in the pool. A non-member sees no row
    -- here at all, so this is also the deny path.
    SELECT trip_id INTO v_from_trip_id
    FROM public.activities
    WHERE id = p_activity_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Activity not found';
    END IF;

    -- Only a real destination day needs a cross-trip check; dropping into the
    -- pool cannot change trips because trip_id is left untouched below.
    IF p_to_day_id IS NOT NULL THEN
        SELECT trip_id INTO v_to_trip_id FROM public.days WHERE id = p_to_day_id;
        IF v_to_trip_id IS NULL THEN
            RAISE EXCEPTION 'Day not found';
        END IF;

        IF v_from_trip_id IS DISTINCT FROM v_to_trip_id THEN
            RAISE EXCEPTION 'An activity cannot move to a different trip';
        END IF;
    END IF;

    -- activities_sync_trip_id fixes trip_id when p_to_day_id is a real day;
    -- when it is NULL, trip_id is left exactly as it was.
    UPDATE public.activities
    SET day_id = p_to_day_id
    WHERE id = p_activity_id;

    -- Renumber the destination container (a day, or the pool when
    -- p_to_day_id is NULL — IS NOT DISTINCT FROM groups NULLs together).
    -- frontend/lib/timeline/reorder.ts computes the same result in the
    -- browser so a drop can paint before this runs. Change both together.
    WITH ordered AS (
        SELECT id,
               ROW_NUMBER() OVER (
                   ORDER BY start_time ASC NULLS LAST, sort_order, created_at
               ) - 1 AS position
        FROM public.activities
        WHERE day_id IS NOT DISTINCT FROM p_to_day_id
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

REVOKE EXECUTE ON FUNCTION public.move_activity(UUID, UUID, INTEGER) FROM anon, public;
GRANT EXECUTE ON FUNCTION public.move_activity(UUID, UUID, INTEGER) TO authenticated;
