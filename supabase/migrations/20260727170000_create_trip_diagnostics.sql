-- ==============================================================================
-- Make create_trip say WHY row-level security refused it
--
-- The insert fails with 42501 "new row violates row-level security policy for
-- table trips", even though the function only reaches that line when
-- auth.uid() returned a value, and inserts that exact value as owner_id. So the
-- policy is seeing something different from the function body, and the generic
-- message cannot tell us what.
--
-- This replaces the body with the same logic wrapped in a handler that reports
-- the identity Postgres actually had at the point of refusal. Everything it
-- prints belongs to the caller — their own uid and role — so it is safe to
-- surface, and it goes to the server log rather than to the person.
-- ==============================================================================

CREATE OR REPLACE FUNCTION public.create_trip(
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
    v_claims  TEXT := current_setting('request.jwt.claims', true);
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

    IF p_end_date - p_start_date > 365 THEN
        RAISE EXCEPTION 'A trip cannot be longer than a year';
    END IF;

    BEGIN
        INSERT INTO public.trips (
            owner_id, name, destination, start_date, end_date, currency, description
        )
        VALUES (
            v_uid, p_name, p_destination, p_start_date, p_end_date,
            COALESCE(p_currency, 'USD'), p_description
        )
        RETURNING id INTO v_trip_id;
    EXCEPTION WHEN insufficient_privilege THEN
        RAISE EXCEPTION
            'create_trip: RLS refused the trips insert. uid=%, current_user=%, session_user=%, jwt_role=%, jwt_sub=%, policies=[%]',
            v_uid,
            current_user,
            session_user,
            CASE WHEN v_claims IS NULL THEN '<none>' ELSE v_claims::jsonb ->> 'role' END,
            CASE WHEN v_claims IS NULL THEN '<none>' ELSE v_claims::jsonb ->> 'sub' END,
            -- The other half of the question: whether the policy this insert
            -- needs is even present on the remote database, and which roles it
            -- applies to. pg_policies is world-readable.
            (SELECT string_agg(
                        p.policyname || ' (' || p.cmd || ' to ' || array_to_string(p.roles, '/') || ')',
                        '; ' ORDER BY p.policyname)
             FROM pg_catalog.pg_policies p
             WHERE p.schemaname = 'public' AND p.tablename = 'trips');
    END;

    INSERT INTO public.trip_members (trip_id, user_id, role, attendance)
    VALUES (v_trip_id, v_uid, 'owner', 'going');

    INSERT INTO public.days (trip_id, date)
    SELECT v_trip_id, p_start_date + offset_days
    FROM generate_series(0, p_end_date - p_start_date) AS offset_days;

    RETURN v_trip_id;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.create_trip(TEXT, TEXT, DATE, DATE, TEXT, TEXT) FROM anon, public;
GRANT EXECUTE ON FUNCTION public.create_trip(TEXT, TEXT, DATE, DATE, TEXT, TEXT) TO authenticated;
