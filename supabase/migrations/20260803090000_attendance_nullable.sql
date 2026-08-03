-- ==============================================================================
-- Nullable attendance — represent "hasn't answered yet"
-- Architecture Document: 03-Architecture.md §5.0
-- ==============================================================================
--
-- trip_members.attendance was NOT NULL DEFAULT 'going', so everyone counted as
-- going the moment they joined. There was no way to say "this person has not
-- answered", which is a different fact from "going" and the one an organizer
-- actually wants to see. Overview could not ask "waiting on N people" because
-- the number was not computable.
--
-- NULL now means unanswered. The inline CHECK needs no change: a CHECK is only
-- violated by a definitively false result, and NULL IN (...) is NULL.
--
-- This lands before Phase 2 on purpose. Once expense_shares exists, changing
-- how attendance is represented stops being a column change and becomes a
-- migration over money data — and an unanswered member must never be silently
-- included in a split.

ALTER TABLE trip_members ALTER COLUMN attendance DROP NOT NULL;
ALTER TABLE trip_members ALTER COLUMN attendance DROP DEFAULT;

-- ==============================================================================
-- join_trip_by_invite: a joiner starts unanswered
-- ==============================================================================
--
-- Unchanged from 20260727094000_phase1_spine.sql except for the attendance
-- literal. Accepting an invite says nothing about whether you can make the
-- dates — that is the question the roster now gets to ask.
--
-- create_trip() is deliberately NOT touched: whoever creates the trip is going,
-- and asking them to confirm their own trip would be noise.

CREATE OR REPLACE FUNCTION public.join_trip_by_invite(p_token UUID)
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
    VALUES (v_invite.trip_id, (SELECT auth.uid()), v_invite.role, NULL)
    ON CONFLICT (trip_id, user_id) DO NOTHING;

    RETURN v_invite.trip_id;
END;
$$;

-- CREATE OR REPLACE preserves the existing privileges; restated so this file
-- describes the end state on its own, like every other RPC in the project.
REVOKE EXECUTE ON FUNCTION public.join_trip_by_invite(UUID) FROM anon, public;
GRANT  EXECUTE ON FUNCTION public.join_trip_by_invite(UUID) TO authenticated;
