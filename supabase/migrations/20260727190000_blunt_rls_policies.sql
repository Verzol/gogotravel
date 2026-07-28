-- ==============================================================================
-- Reduce RLS to deny-by-default membership scoping
-- Architecture Document §5.0 (server-first authorization, decided 2026-07-27)
--
-- What changes and why:
--
--   Role matrices leave the policies. `has_trip_role(trip_id, ARRAY['owner',
--   'editor'])` on days and activities encoded a product rule — who may edit an
--   itinerary — in a place where it cannot be unit-tested, cannot explain
--   itself, and fails closed and silently. Those rules already live in
--   app/actions/, which is where they are now enforced.
--
--   Membership scoping stays, on every table. That is the guarantee worth
--   having in Postgres: if a server action is wrong, or the anon key leaks, the
--   damage is bounded to trips the caller belongs to rather than the database.
--
--   Ownership tests stay on destructive operations. `owner_id = auth.uid()` is
--   one comparison, not a role matrix, and it is the cheapest possible cap on
--   the blast radius of "delete the trip".
--
--   Everything becomes TO authenticated. Previously most policies applied to
--   `public`, which includes `anon`. Nothing anonymous should reach a base
--   table at all — the Phase 4 share view is a separate sanitized projection,
--   never a widened policy.
--
-- Two deliberate exceptions to the blunting, both explained at their table
-- below: trip_invites stays owner-only, and trips loses its INSERT policy
-- entirely.
-- ==============================================================================

-- ==============================================================================
-- 1. Clear the old set
-- Policies are dropped before private.has_trip_role because they depend on it.
-- ==============================================================================
DROP POLICY IF EXISTS "Authenticated users can view profiles" ON users;
DROP POLICY IF EXISTS "Users can update own profile" ON users;

DROP POLICY IF EXISTS "Members can view their trips" ON trips;
DROP POLICY IF EXISTS "Users can create trips they own" ON trips;
DROP POLICY IF EXISTS "Owners can update trips" ON trips;
DROP POLICY IF EXISTS "Owners can delete trips" ON trips;

DROP POLICY IF EXISTS "Members can view the member roster" ON trip_members;
DROP POLICY IF EXISTS "Owners can manage members" ON trip_members;
DROP POLICY IF EXISTS "Members can update their own row" ON trip_members;
DROP POLICY IF EXISTS "Members can leave a trip" ON trip_members;

DROP POLICY IF EXISTS "Owners can manage invites" ON trip_invites;

DROP POLICY IF EXISTS "Members can view days" ON days;
DROP POLICY IF EXISTS "Editors and owners can manage days" ON days;

DROP POLICY IF EXISTS "Members can view activities" ON activities;
DROP POLICY IF EXISTS "Editors and owners can manage activities" ON activities;

-- Deliberately removed rather than left unused. Its presence invites putting
-- role checks back into policies, which is the thing §5.0 decided against.
DROP FUNCTION IF EXISTS private.has_trip_role(UUID, TEXT[]);

-- ==============================================================================
-- 2. One new helper
-- Profiles were readable by every authenticated user (`USING (true)`), which
-- exposed the email of anyone with an account to anyone with an account. The
-- roster still has to render, so the question becomes "do we share a trip?".
-- SECURITY DEFINER for the usual reason: it reads trip_members, whose own
-- policy would otherwise recurse.
-- ==============================================================================
CREATE FUNCTION private.shares_trip_with(p_user_id UUID)
RETURNS BOOLEAN
LANGUAGE sql SECURITY DEFINER STABLE SET search_path = ''
AS $$
    SELECT EXISTS (
        SELECT 1
        FROM public.trip_members mine
        JOIN public.trip_members theirs ON theirs.trip_id = mine.trip_id
        WHERE mine.user_id = auth.uid()
          AND theirs.user_id = p_user_id
    );
$$;

-- ==============================================================================
-- 3. The new set
--
-- A note on `auth.uid()` versus `(SELECT auth.uid())`. The old policies used the
-- subselect form, which Supabase recommends so the value is cached as an
-- InitPlan instead of being re-evaluated per row. The one policy that provably
-- misbehaved (§5.4) was written that way, and the plain call is what these use
-- now. If trip editing and deletion work from here on, that difference is the
-- most likely explanation, and §5.4 can be closed.
-- ==============================================================================

-- USERS: yourself, and people you actually plan trips with.
CREATE POLICY "Read own profile and co-members" ON users
    FOR SELECT TO authenticated
    USING (id = auth.uid() OR private.shares_trip_with(id));

CREATE POLICY "Update own profile" ON users
    FOR UPDATE TO authenticated
    USING (id = auth.uid())
    WITH CHECK (id = auth.uid());

-- TRIPS.
-- No INSERT policy: a trip is only ever created by public.create_trip(), which
-- is SECURITY DEFINER and assigns owner_id from auth.uid() itself. This also
-- retires the policy described in §5.4, which refused rows that satisfied it —
-- leaving a broken policy in place would be a landmine for the next writer.
CREATE POLICY "Members read their trips" ON trips
    FOR SELECT TO authenticated
    USING (private.is_trip_member(id));

CREATE POLICY "Owner writes the trip" ON trips
    FOR UPDATE TO authenticated
    USING (owner_id = auth.uid())
    WITH CHECK (owner_id = auth.uid());

CREATE POLICY "Owner deletes the trip" ON trips
    FOR DELETE TO authenticated
    USING (owner_id = auth.uid());

-- TRIP MEMBERS.
-- No INSERT policy: both paths that create a membership are SECURITY DEFINER
-- RPCs (create_trip, join_trip_by_invite). A token is not a membership.
-- "Your own row, or you own the trip" is as blunt as this can get while still
-- being true; the trip_members_guard trigger keeps a member from editing their
-- own role, which RLS cannot express.
CREATE POLICY "Members read the roster" ON trip_members
    FOR SELECT TO authenticated
    USING (private.is_trip_member(trip_id));

CREATE POLICY "Own row or trip owner writes membership" ON trip_members
    FOR UPDATE TO authenticated
    USING (user_id = auth.uid() OR private.is_trip_owner(trip_id))
    WITH CHECK (user_id = auth.uid() OR private.is_trip_owner(trip_id));

-- Leaving and removing are the same operation to Postgres. Which one is
-- allowed — and that an organizer may not leave — is decided in
-- app/actions/members.ts.
CREATE POLICY "Own row or trip owner removes membership" ON trip_members
    FOR DELETE TO authenticated
    USING (user_id = auth.uid() OR private.is_trip_owner(trip_id));

-- TRIP INVITES: stays owner-only, and is the one place blunting to "member"
-- would be a downgrade rather than a simplification. The row *contains* the
-- token, and the token is the capability — anyone who can read it can hand out
-- access. Membership is not a sufficient boundary for that.
CREATE POLICY "Owner manages invites" ON trip_invites
    FOR ALL TO authenticated
    USING (private.is_trip_owner(trip_id))
    WITH CHECK (private.is_trip_owner(trip_id));

-- DAYS: members read and write. Editor-versus-viewer is enforced in
-- app/actions/trips.ts and app/actions/activities.ts.
CREATE POLICY "Members read days" ON days
    FOR SELECT TO authenticated
    USING (private.is_trip_member(trip_id));

CREATE POLICY "Members write days" ON days
    FOR ALL TO authenticated
    USING (private.is_trip_member(trip_id))
    WITH CHECK (private.is_trip_member(trip_id));

-- ACTIVITIES: same, reached through the day's trip.
CREATE POLICY "Members read activities" ON activities
    FOR SELECT TO authenticated
    USING (private.is_trip_member(private.day_trip_id(day_id)));

CREATE POLICY "Members write activities" ON activities
    FOR ALL TO authenticated
    USING (private.is_trip_member(private.day_trip_id(day_id)))
    WITH CHECK (private.is_trip_member(private.day_trip_id(day_id)));
