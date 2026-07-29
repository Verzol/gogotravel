-- ==============================================================================
-- Retire private.day_trip_id()
-- Architecture Document: 03-Architecture.md §5.1
-- ==============================================================================
--
-- It answered "which trip does this day belong to?", which was the only way an
-- activity could be scoped to a trip back when day_id was NOT NULL. Since
-- 20260729090000 an activity carries its own trip_id and the policies read it
-- directly, and 20260728120000 had already taken it out of move_activity.
-- Nothing calls it.
--
-- Dropped rather than left in place, for the same reason has_trip_role was in
-- 20260727190000: a helper that reaches the trip *through the day* invites
-- writing the next policy that way, and an activity in the unscheduled pool has
-- no day to reach through. The hop it encodes is no longer true of the model.

DROP FUNCTION IF EXISTS private.day_trip_id(UUID);
