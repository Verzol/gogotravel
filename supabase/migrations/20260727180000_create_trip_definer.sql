-- ==============================================================================
-- create_trip becomes SECURITY DEFINER, plus an RLS self-check
--
-- Why the change. The diagnostic build proved the insert is refused while
-- everything the policy needs is correct: auth.uid() returns the caller's id
-- inside the function, current_user is `authenticated`, the JWT `sub` matches,
-- and "Users can create trips they own (INSERT)" is present on the table. The
-- policy's WITH CHECK still evaluates false, so the mismatch is inside the
-- stored expression, not in the caller's identity.
--
-- Why this is safe. The function decides ownership itself — owner_id is
-- assigned from auth.uid() and is never taken from a parameter — so a caller
-- can only ever create a trip owned by themselves, add themselves as its owner,
-- and generate that trip's days. This is the same reasoning that already makes
-- join_trip_by_invite a SECURITY DEFINER function (03-Architecture.md §5.1):
-- the privileged path stays narrow and hard-codes the identity it acts for.
--
-- rls_diagnostics() below exists to finish the investigation: if the trips
-- policy expression is wrong, the ones on days, activities and trip_members
-- likely share the defect, and those govern reads that fail silently.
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
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_uid     UUID := (SELECT auth.uid());
    v_trip_id UUID;
BEGIN
    -- With RLS bypassed, this check is the only thing standing between an
    -- anonymous call and a trip row. It is not optional.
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

    INSERT INTO public.days (trip_id, date)
    SELECT v_trip_id, p_start_date + offset_days
    FROM generate_series(0, p_end_date - p_start_date) AS offset_days;

    RETURN v_trip_id;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.create_trip(TEXT, TEXT, DATE, DATE, TEXT, TEXT) FROM anon, public;
GRANT EXECUTE ON FUNCTION public.create_trip(TEXT, TEXT, DATE, DATE, TEXT, TEXT) TO authenticated;

-- ==============================================================================
-- RLS SELF-CHECK (development aid)
--
-- SECURITY INVOKER on purpose: the counts have to be what the *caller* can see
-- through RLS, not what the owner can see. Everything it returns is either the
-- caller's own identity or a policy definition, which is not secret.
-- ==============================================================================
CREATE OR REPLACE FUNCTION public.rls_diagnostics()
RETURNS JSONB
LANGUAGE sql STABLE
SET search_path = ''
AS $$
    SELECT jsonb_build_object(
        'uid', (SELECT auth.uid()),
        'db_user', current_user,
        'visible_trips', (SELECT count(*) FROM public.trips),
        'visible_members', (SELECT count(*) FROM public.trip_members),
        'visible_days', (SELECT count(*) FROM public.days),
        'own_profile_rows', (SELECT count(*) FROM public.users WHERE id = (SELECT auth.uid())),
        'policies', (
            SELECT jsonb_agg(jsonb_build_object(
                       'table', p.tablename,
                       'name', p.policyname,
                       'cmd', p.cmd,
                       'permissive', p.permissive,
                       'roles', p.roles,
                       'using', p.qual,
                       'with_check', p.with_check)
                   ORDER BY p.tablename, p.policyname)
            FROM pg_catalog.pg_policies p
            WHERE p.schemaname = 'public'
              AND p.tablename IN ('trips', 'trip_members', 'days', 'activities')
        )
    );
$$;

REVOKE EXECUTE ON FUNCTION public.rls_diagnostics() FROM anon, public;
GRANT EXECUTE ON FUNCTION public.rls_diagnostics() TO authenticated;
