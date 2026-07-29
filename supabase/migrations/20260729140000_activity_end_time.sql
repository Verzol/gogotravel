-- ==============================================================================
-- Activities get an end time
-- Architecture Document: 03-Architecture.md §6 (data model)
-- ==============================================================================
--
-- start_time alone could only say when something begins, so a day's timeline
-- could not show how much of the day an activity actually takes. end_time is
-- nullable on purpose: "19:00 dinner" with no end is a normal, complete answer,
-- and forcing a guess would put invented data in the plan.
--
-- Overnight is real on this product (a 23:00 sleeper bus arriving 06:00), so
-- end_time < start_time means "the next morning". There is no date here to say
-- so explicitly, and adding one would make every ordinary activity carry a
-- redundant date column. Anything comparing the two has to normalise: see
-- normalise() in frontend/lib/timeline/time.ts, which is the only place that
-- rule is implemented.
--
-- Ordering is untouched — the timeline still sorts by start_time, so
-- move_activity() and compareActivities() need no change.

ALTER TABLE activities ADD COLUMN end_time TIME;

-- An end with no beginning is not a partial answer, it is a broken row. Blunt
-- enough to live in the database rather than only in the action.
ALTER TABLE activities
    ADD CONSTRAINT activities_end_needs_start
    CHECK (end_time IS NULL OR start_time IS NOT NULL);
