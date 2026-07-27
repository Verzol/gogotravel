-- ==============================================================================
-- Phase 1: Spine (Auth, Trips, Members, Invites, Days, Activities)
-- Architecture Document: 03-Architecture.md (§4 data model, §5 authorization)
-- ==============================================================================

CREATE EXTENSION IF NOT EXISTS moddatetime SCHEMA extensions;

-- Private schema for RLS helper functions. SECURITY DEFINER helpers are the
-- standard fix for the "infinite recursion detected in policy" problem that
-- occurs when a table's policy subqueries the same table (directly or via
-- another table's policy). They live outside `public` so PostgREST does not
-- expose them as RPC endpoints.
CREATE SCHEMA IF NOT EXISTS private;

-- ==============================================================================
-- TABLES
-- ==============================================================================

-- 1. USERS
-- Maps to auth.users (Supabase native auth) to store public profile data.
-- Rows are created by the on_auth_user_created trigger below, never by clients.
CREATE TABLE users (
    id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    email TEXT NOT NULL,
    display_name TEXT,
    avatar_url TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. TRIPS
CREATE TABLE trips (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    destination TEXT,
    start_date DATE,
    end_date DATE,
    currency TEXT NOT NULL DEFAULT 'USD',
    cover_url TEXT,
    is_public BOOLEAN NOT NULL DEFAULT FALSE,
    public_slug TEXT UNIQUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CHECK (start_date IS NULL OR end_date IS NULL OR start_date <= end_date)
);

-- 3. TRIP MEMBERS
CREATE TABLE trip_members (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    trip_id UUID NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    role TEXT NOT NULL CHECK (role IN ('owner', 'editor', 'viewer')),
    attendance TEXT NOT NULL CHECK (attendance IN ('going', 'maybe', 'no')) DEFAULT 'going',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE(trip_id, user_id)
);

-- 4. TRIP INVITES
-- v1 invitation mechanism: shareable links only (no email sending).
-- The owner generates a link whose token maps to a row here with a baked-in
-- role. Joining happens through the join_trip_by_invite() RPC below, so the
-- token itself never needs a permissive RLS read path.
CREATE TABLE trip_invites (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    trip_id UUID NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
    token UUID NOT NULL UNIQUE DEFAULT gen_random_uuid(),
    role TEXT NOT NULL CHECK (role IN ('editor', 'viewer')) DEFAULT 'editor',
    created_by UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    expires_at TIMESTAMPTZ,
    revoked_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 5. DAYS
CREATE TABLE days (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    trip_id UUID NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
    date DATE NOT NULL,
    note TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE(trip_id, date)
);

-- 6. ACTIVITIES
CREATE TABLE activities (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    day_id UUID NOT NULL REFERENCES days(id) ON DELETE CASCADE,
    -- place_id UUID REFERENCES places(id) ON DELETE SET NULL, -- Deferred to Phase 3 (Map)
    title TEXT NOT NULL,
    start_time TIME,
    category TEXT,
    status TEXT NOT NULL CHECK (status IN ('idea', 'maybe', 'confirmed')) DEFAULT 'idea',
    sort_order INTEGER NOT NULL DEFAULT 0,
    notes TEXT,
    created_by UUID REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ==============================================================================
-- INDEXES
-- ==============================================================================
CREATE INDEX idx_trips_owner_id ON trips(owner_id);
CREATE INDEX idx_trip_members_user_id ON trip_members(user_id);
CREATE INDEX idx_trip_members_trip_id ON trip_members(trip_id);
CREATE INDEX idx_trip_invites_trip_id ON trip_invites(trip_id);
CREATE INDEX idx_days_trip_id ON days(trip_id);
CREATE INDEX idx_activities_day_id ON activities(day_id);

-- ==============================================================================
-- updated_at TRIGGERS
-- ==============================================================================
CREATE TRIGGER set_users_updated_at BEFORE UPDATE ON users
    FOR EACH ROW EXECUTE FUNCTION extensions.moddatetime(updated_at);
CREATE TRIGGER set_trips_updated_at BEFORE UPDATE ON trips
    FOR EACH ROW EXECUTE FUNCTION extensions.moddatetime(updated_at);
CREATE TRIGGER set_days_updated_at BEFORE UPDATE ON days
    FOR EACH ROW EXECUTE FUNCTION extensions.moddatetime(updated_at);
CREATE TRIGGER set_activities_updated_at BEFORE UPDATE ON activities
    FOR EACH ROW EXECUTE FUNCTION extensions.moddatetime(updated_at);

-- ==============================================================================
-- PROFILE CREATION (signup)
-- Clients cannot INSERT into users; the profile row is created server-side
-- when Supabase Auth creates the auth.users row.
-- ==============================================================================
CREATE FUNCTION public.handle_new_user()
RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
    INSERT INTO public.users (id, email, display_name, avatar_url)
    VALUES (
        NEW.id,
        NEW.email,
        COALESCE(NEW.raw_user_meta_data->>'display_name', NEW.raw_user_meta_data->>'full_name', split_part(NEW.email, '@', 1)),
        NEW.raw_user_meta_data->>'avatar_url'
    );
    RETURN NEW;
END;
$$;

CREATE TRIGGER on_auth_user_created
    AFTER INSERT ON auth.users
    FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- ==============================================================================
-- RLS HELPER FUNCTIONS (SECURITY DEFINER — bypass RLS to avoid policy recursion)
-- ==============================================================================
CREATE FUNCTION private.is_trip_member(p_trip_id UUID)
RETURNS BOOLEAN
LANGUAGE sql SECURITY DEFINER STABLE SET search_path = ''
AS $$
    SELECT EXISTS (
        SELECT 1 FROM public.trip_members
        WHERE trip_id = p_trip_id AND user_id = (SELECT auth.uid())
    );
$$;

CREATE FUNCTION private.has_trip_role(p_trip_id UUID, p_roles TEXT[])
RETURNS BOOLEAN
LANGUAGE sql SECURITY DEFINER STABLE SET search_path = ''
AS $$
    SELECT EXISTS (
        SELECT 1 FROM public.trip_members
        WHERE trip_id = p_trip_id
          AND user_id = (SELECT auth.uid())
          AND role = ANY(p_roles)
    );
$$;

CREATE FUNCTION private.is_trip_owner(p_trip_id UUID)
RETURNS BOOLEAN
LANGUAGE sql SECURITY DEFINER STABLE SET search_path = ''
AS $$
    SELECT EXISTS (
        SELECT 1 FROM public.trips
        WHERE id = p_trip_id AND owner_id = (SELECT auth.uid())
    );
$$;

CREATE FUNCTION private.day_trip_id(p_day_id UUID)
RETURNS UUID
LANGUAGE sql SECURITY DEFINER STABLE SET search_path = ''
AS $$
    SELECT trip_id FROM public.days WHERE id = p_day_id;
$$;

-- ==============================================================================
-- ROLE-ESCALATION GUARD
-- RLS cannot restrict which columns an UPDATE touches, so the "members can
-- update their own attendance" policy alone would let a viewer set their own
-- role to 'owner'. This trigger closes that hole.
-- ==============================================================================
CREATE FUNCTION public.guard_trip_member_update()
RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
    IF (NEW.role IS DISTINCT FROM OLD.role
        OR NEW.user_id IS DISTINCT FROM OLD.user_id
        OR NEW.trip_id IS DISTINCT FROM OLD.trip_id)
       AND NOT private.is_trip_owner(OLD.trip_id) THEN
        RAISE EXCEPTION 'Only the trip owner can change member roles';
    END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER trip_members_guard
    BEFORE UPDATE ON trip_members
    FOR EACH ROW EXECUTE FUNCTION public.guard_trip_member_update();

-- ==============================================================================
-- JOIN VIA INVITE LINK (RPC)
-- SECURITY DEFINER so the joining user never needs read access to trip_invites
-- or insert access to trip_members.
-- ==============================================================================
CREATE FUNCTION public.join_trip_by_invite(p_token UUID)
RETURNS UUID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
    v_invite RECORD;
BEGIN
    IF (SELECT auth.uid()) IS NULL THEN
        RAISE EXCEPTION 'Must be signed in to join a trip';
    END IF;

    SELECT * INTO v_invite
    FROM public.trip_invites
    WHERE token = p_token
      AND revoked_at IS NULL
      AND (expires_at IS NULL OR expires_at > NOW());

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Invalid or expired invite link';
    END IF;

    INSERT INTO public.trip_members (trip_id, user_id, role, attendance)
    VALUES (v_invite.trip_id, (SELECT auth.uid()), v_invite.role, 'going')
    ON CONFLICT (trip_id, user_id) DO NOTHING;

    RETURN v_invite.trip_id;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.join_trip_by_invite(UUID) FROM anon, public;

-- ==============================================================================
-- ROW LEVEL SECURITY POLICIES
-- ==============================================================================
ALTER TABLE users ENABLE ROW LEVEL SECURITY;
ALTER TABLE trips ENABLE ROW LEVEL SECURITY;
ALTER TABLE trip_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE trip_invites ENABLE ROW LEVEL SECURITY;
ALTER TABLE days ENABLE ROW LEVEL SECURITY;
ALTER TABLE activities ENABLE ROW LEVEL SECURITY;

-- USERS: profiles visible to authenticated users (needed to render co-members);
-- only the owner may update; no client INSERT/DELETE (trigger + auth cascade).
CREATE POLICY "Authenticated users can view profiles" ON users
    FOR SELECT TO authenticated USING (true);
CREATE POLICY "Users can update own profile" ON users
    FOR UPDATE USING ((SELECT auth.uid()) = id)
    WITH CHECK ((SELECT auth.uid()) = id);

-- TRIPS: members read; owner writes. The Phase 4 public share view will be a
-- separate sanitized projection (SECURITY DEFINER view/RPC keyed on
-- public_slug) — is_public deliberately does NOT widen this policy, so anon
-- users can never select raw trip rows.
CREATE POLICY "Members can view their trips" ON trips
    FOR SELECT USING (private.is_trip_member(id));
CREATE POLICY "Users can create trips they own" ON trips
    FOR INSERT WITH CHECK ((SELECT auth.uid()) = owner_id);
CREATE POLICY "Owners can update trips" ON trips
    FOR UPDATE USING ((SELECT auth.uid()) = owner_id)
    WITH CHECK ((SELECT auth.uid()) = owner_id);
CREATE POLICY "Owners can delete trips" ON trips
    FOR DELETE USING ((SELECT auth.uid()) = owner_id);

-- TRIP MEMBERS: members see the roster; the trip owner manages it. The owner
-- bootstraps their own member row at trip creation (is_trip_owner reads
-- trips.owner_id, so it works before any member row exists). Self-service
-- attendance updates are allowed; the trip_members_guard trigger blocks role
-- changes by non-owners.
CREATE POLICY "Members can view the member roster" ON trip_members
    FOR SELECT USING (private.is_trip_member(trip_id));
CREATE POLICY "Owners can manage members" ON trip_members
    FOR ALL USING (private.is_trip_owner(trip_id))
    WITH CHECK (private.is_trip_owner(trip_id));
CREATE POLICY "Members can update their own row" ON trip_members
    FOR UPDATE USING ((SELECT auth.uid()) = user_id)
    WITH CHECK ((SELECT auth.uid()) = user_id);
CREATE POLICY "Members can leave a trip" ON trip_members
    FOR DELETE USING ((SELECT auth.uid()) = user_id AND role <> 'owner');

-- TRIP INVITES: owner-only. Joining happens through join_trip_by_invite(),
-- which is SECURITY DEFINER, so invitees never read this table directly.
CREATE POLICY "Owners can manage invites" ON trip_invites
    FOR ALL USING (private.is_trip_owner(trip_id))
    WITH CHECK (private.is_trip_owner(trip_id));

-- DAYS: members read; owner/editor write.
CREATE POLICY "Members can view days" ON days
    FOR SELECT USING (private.is_trip_member(trip_id));
CREATE POLICY "Editors and owners can manage days" ON days
    FOR ALL USING (private.has_trip_role(trip_id, ARRAY['owner', 'editor']))
    WITH CHECK (private.has_trip_role(trip_id, ARRAY['owner', 'editor']));

-- ACTIVITIES: members read; owner/editor write.
CREATE POLICY "Members can view activities" ON activities
    FOR SELECT USING (private.is_trip_member(private.day_trip_id(day_id)));
CREATE POLICY "Editors and owners can manage activities" ON activities
    FOR ALL USING (private.has_trip_role(private.day_trip_id(day_id), ARRAY['owner', 'editor']))
    WITH CHECK (private.has_trip_role(private.day_trip_id(day_id), ARRAY['owner', 'editor']));

-- ==============================================================================
-- REALTIME
-- With RLS enabled, Realtime only delivers rows the subscriber can SELECT.
-- ==============================================================================
ALTER PUBLICATION supabase_realtime ADD TABLE days, activities, trip_members;
