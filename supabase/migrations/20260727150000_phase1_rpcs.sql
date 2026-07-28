-- ==============================================================================
-- Phase 1: Transactional RPCs
-- Architecture Document: 03-Architecture.md (§6.1 create trip, §13 build plan)
--
-- Every function here exists because the operation touches more than one table
-- and must not half-happen. Doing these as separate PostgREST calls from the
-- server action leaves orphans when the second call fails.
--
-- Security model: these are SECURITY INVOKER (the default) except where a
-- caller legitimately has no read path to the rows involved. RLS therefore
-- still applies inside them — the function buys atomicity, not privilege.
-- preview_invite is the one exception, and it is explained at its definition.
-- ==============================================================================

-- A trip's blurb. The create/edit form has always posted it (F2); the column
-- was missed in the spine migration.
ALTER TABLE trips ADD COLUMN description TEXT;

-- ==============================================================================
-- CREATE TRIP (UC-04)
-- Trip + the owner's membership + one day per date, in one transaction.
--
-- The insert order matters and is load-bearing:
--   1. trips     — allowed by "Users can create trips they own" (owner_id = uid)
--   2. members   — allowed by "Owners can manage members", which reads
--                  trips.owner_id, so it passes before any member row exists
--   3. days      — needs has_trip_role('owner'), so it must come after step 2
-- ==============================================================================
CREATE FUNCTION public.create_trip(
    p_name        TEXT,
    p_destination TEXT,
    p_start_date  DATE,
    p_end_date    DATE,
    p_currency    TEXT,
    p_description TEXT DEFAULT NULL
)
RETURNS UUID
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
    v_uid     UUID := (SELECT auth.uid());
    v_trip_id UUID;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'Must be signed in to create a trip';
    END IF;

    IF p_start_date IS NULL OR p_end_date IS NULL THEN
        RAISE EXCEPTION 'A trip needs both a start and an end date';
    END IF;

    IF p_end_date < p_start_date THEN
        RAISE EXCEPTION 'The end date cannot come before the start date';
    END IF;

    -- Nothing in the product needs a multi-year range, and without a ceiling a
    -- typo in the year field inserts tens of thousands of days.
    IF p_end_date - p_start_date > 365 THEN
        RAISE EXCEPTION 'A trip cannot be longer than a year';
    END IF;

    INSERT INTO public.trips (
        owner_id, name, destination, start_date, end_date, currency, description
    )
    VALUES (
        v_uid, p_name, p_destination, p_start_date, p_end_date,
        COALESCE(p_currency, 'USD'), p_description
    )
    RETURNING id INTO v_trip_id;

    INSERT INTO public.trip_members (trip_id, user_id, role, attendance)
    VALUES (v_trip_id, v_uid, 'owner', 'going');

    -- Integer offsets rather than a timestamp series: date + int stays in the
    -- date domain, so no cast through timestamptz and no dependence on the
    -- session's TimeZone to land on the right calendar day.
    INSERT INTO public.days (trip_id, date)
    SELECT v_trip_id, p_start_date + offset_days
    FROM generate_series(0, p_end_date - p_start_date) AS offset_days;

    RETURN v_trip_id;
END;
$$;

-- ==============================================================================
-- UPDATE TRIP + DAY RECONCILIATION (UC-05)
-- Changing the date range adds the newly covered dates and drops the ones that
-- fell outside. Dropping a day cascades its activities, which is why the caller
-- is expected to confirm first — see trip_days_at_risk() below.
--
-- Days are keyed by (trip_id, date), so ON CONFLICT DO NOTHING preserves the
-- notes and activities on dates that survive the change.
-- ==============================================================================
CREATE FUNCTION public.update_trip(
    p_trip_id     UUID,
    p_name        TEXT,
    p_destination TEXT,
    p_start_date  DATE,
    p_end_date    DATE,
    p_currency    TEXT,
    p_description TEXT DEFAULT NULL
)
RETURNS VOID
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
    IF p_start_date IS NULL OR p_end_date IS NULL THEN
        RAISE EXCEPTION 'A trip needs both a start and an end date';
    END IF;

    IF p_end_date < p_start_date THEN
        RAISE EXCEPTION 'The end date cannot come before the start date';
    END IF;

    IF p_end_date - p_start_date > 365 THEN
        RAISE EXCEPTION 'A trip cannot be longer than a year';
    END IF;

    UPDATE public.trips
    SET name        = p_name,
        destination = p_destination,
        start_date  = p_start_date,
        end_date    = p_end_date,
        currency    = COALESCE(p_currency, currency),
        description = p_description
    WHERE id = p_trip_id;

    -- RLS filters the row out rather than erroring, so a non-owner sees zero
    -- rows updated. Fail loudly instead of silently reconciling days.
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Trip not found, or you are not its organizer';
    END IF;

    DELETE FROM public.days
    WHERE trip_id = p_trip_id
      AND (date < p_start_date OR date > p_end_date);

    INSERT INTO public.days (trip_id, date)
    SELECT p_trip_id, p_start_date + offset_days
    FROM generate_series(0, p_end_date - p_start_date) AS offset_days
    ON CONFLICT (trip_id, date) DO NOTHING;
END;
$$;

-- ==============================================================================
-- WHAT A DATE CHANGE WOULD COST (PRD F2 AC5)
-- Read-only. Lets the settings form say "this removes 2 days and 3 activities"
-- before anything is deleted.
-- ==============================================================================
CREATE FUNCTION public.trip_days_at_risk(
    p_trip_id    UUID,
    p_start_date DATE,
    p_end_date   DATE
)
RETURNS TABLE (day_count INTEGER, activity_count INTEGER)
LANGUAGE sql STABLE
SET search_path = ''
AS $$
    WITH dropped AS (
        SELECT id FROM public.days
        WHERE trip_id = p_trip_id
          AND (date < p_start_date OR date > p_end_date)
    )
    SELECT
        (SELECT COUNT(*)::INTEGER FROM dropped),
        (SELECT COUNT(*)::INTEGER FROM public.activities
          WHERE day_id IN (SELECT id FROM dropped));
$$;

-- ==============================================================================
-- MOVE / REORDER AN ACTIVITY (UC-18)
-- Sets day_id and renumbers sort_order across the destination day in one
-- statement, so a drag never leaves two cards claiming the same slot.
--
-- The renumbering order mirrors the read-side comparator in
-- frontend/lib/data/trips.ts (timed first in clock order, then untimed by
-- sort_order). Keeping them identical is what makes p_to_index — an index into
-- the list the person is actually looking at — land where they dropped it.
-- ==============================================================================
CREATE FUNCTION public.move_activity(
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
BEGIN
    SELECT day_id INTO v_from_day_id
    FROM public.activities
    WHERE id = p_activity_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Activity not found';
    END IF;

    -- An activity reaches its trip only through its day, so moving it to a day
    -- on another trip would silently hand it to a different group.
    IF private.day_trip_id(v_from_day_id) IS DISTINCT FROM private.day_trip_id(p_to_day_id) THEN
        RAISE EXCEPTION 'An activity cannot move to a different trip';
    END IF;

    UPDATE public.activities
    SET day_id = p_to_day_id
    WHERE id = p_activity_id;

    -- Renumber the destination day. The moved card is pulled out of the
    -- ordering and re-inserted at p_to_index by the sort key below: everything
    -- gets an integer position, the moved one gets p_to_index - 0.5 so it lands
    -- between its new neighbours, then row_number() flattens it all back.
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

-- ==============================================================================
-- INVITE PREVIEW (UC-08, the landing page before accepting)
-- SECURITY DEFINER, and the only function here that is: someone holding an
-- invite link is by definition not yet a member, so they have no RLS read path
-- to the trip they are being asked to join.
--
-- It returns the name, destination and dates and nothing else — no member list,
-- no timeline, no owner identity. The token is the capability; this is the
-- narrowest projection that lets the landing page say what the trip is.
-- ==============================================================================
CREATE FUNCTION public.preview_invite(p_token UUID)
RETURNS TABLE (
    outcome     TEXT,
    trip_id     UUID,
    name        TEXT,
    destination TEXT,
    start_date  DATE,
    end_date    DATE,
    role        TEXT
)
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_invite RECORD;
    v_trip   RECORD;
    v_uid    UUID := (SELECT auth.uid());
BEGIN
    SELECT * INTO v_invite
    FROM public.trip_invites
    WHERE token = p_token;

    IF NOT FOUND THEN
        RETURN QUERY SELECT 'unknown'::TEXT, NULL::UUID, NULL::TEXT, NULL::TEXT,
                            NULL::DATE, NULL::DATE, NULL::TEXT;
        RETURN;
    END IF;

    IF v_invite.revoked_at IS NOT NULL THEN
        RETURN QUERY SELECT 'revoked'::TEXT, NULL::UUID, NULL::TEXT, NULL::TEXT,
                            NULL::DATE, NULL::DATE, NULL::TEXT;
        RETURN;
    END IF;

    IF v_invite.expires_at IS NOT NULL AND v_invite.expires_at <= NOW() THEN
        RETURN QUERY SELECT 'expired'::TEXT, NULL::UUID, NULL::TEXT, NULL::TEXT,
                            NULL::DATE, NULL::DATE, NULL::TEXT;
        RETURN;
    END IF;

    SELECT t.id, t.name, t.destination, t.start_date, t.end_date INTO v_trip
    FROM public.trips t
    WHERE t.id = v_invite.trip_id;

    IF NOT FOUND THEN
        RETURN QUERY SELECT 'unknown'::TEXT, NULL::UUID, NULL::TEXT, NULL::TEXT,
                            NULL::DATE, NULL::DATE, NULL::TEXT;
        RETURN;
    END IF;

    RETURN QUERY SELECT
        CASE
            WHEN v_uid IS NOT NULL AND EXISTS (
                SELECT 1 FROM public.trip_members m
                WHERE m.trip_id = v_trip.id AND m.user_id = v_uid
            ) THEN 'already-member'
            ELSE 'ok'
        END::TEXT,
        v_trip.id, v_trip.name, v_trip.destination,
        v_trip.start_date, v_trip.end_date, v_invite.role;
END;
$$;

-- ==============================================================================
-- EXECUTE GRANTS
-- Postgres grants EXECUTE to PUBLIC on every new function, so each one is
-- revoked and then handed back to `authenticated` only. None of these are
-- reachable without a session — including preview_invite, whose route is behind
-- the auth redirect in proxy.ts.
-- ==============================================================================
REVOKE EXECUTE ON FUNCTION public.create_trip(TEXT, TEXT, DATE, DATE, TEXT, TEXT) FROM anon, public;
REVOKE EXECUTE ON FUNCTION public.update_trip(UUID, TEXT, TEXT, DATE, DATE, TEXT, TEXT) FROM anon, public;
REVOKE EXECUTE ON FUNCTION public.trip_days_at_risk(UUID, DATE, DATE) FROM anon, public;
REVOKE EXECUTE ON FUNCTION public.move_activity(UUID, UUID, INTEGER) FROM anon, public;
REVOKE EXECUTE ON FUNCTION public.preview_invite(UUID) FROM anon, public;

GRANT EXECUTE ON FUNCTION public.create_trip(TEXT, TEXT, DATE, DATE, TEXT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.update_trip(UUID, TEXT, TEXT, DATE, DATE, TEXT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.trip_days_at_risk(UUID, DATE, DATE) TO authenticated;
GRANT EXECUTE ON FUNCTION public.move_activity(UUID, UUID, INTEGER) TO authenticated;
GRANT EXECUTE ON FUNCTION public.preview_invite(UUID) TO authenticated;
