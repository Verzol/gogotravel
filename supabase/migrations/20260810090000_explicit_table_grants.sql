-- ==============================================================================
-- Explicit table privileges for anon / authenticated / service_role
-- Architecture Document: 03-Architecture.md (§5.0 authorization, §5.3)
-- ==============================================================================
--
-- Every table in this schema has been readable and writable by the API roles
-- since Phase 1, and **no migration ever said so**. It worked because a
-- Supabase project ships with a default privilege that hands the API roles
-- everything on tables created in `public`, and the app has been living on that
-- default for its whole life.
--
-- That default is not part of this repository, and it is not stable. A local
-- stack brought up with Supabase CLI 2.109.1 has the newer, hardened version of
-- it:
--
--   pg_default_acl, tables created by `postgres` in `public`
--     cloud (older bootstrap) : anon, authenticated = arwdDxtm
--     local (CLI 2.109.1)     : anon, authenticated = Dxtm
--
-- `Dxtm` is TRUNCATE, REFERENCES, TRIGGER and MAINTAIN — everything except the
-- four that matter. So the identical migration set produces an app that works
-- against the cloud project and answers 401 on every read against a local one.
--
-- **`supabase db diff` reports "No schema changes found" across this**, because
-- it compares schema objects and not role privileges. The ledger matched
-- 19-for-19, the diff was empty, and the two databases still disagreed about
-- whether `authenticated` may select a row. That is the whole reason this file
-- exists: the gap was invisible to every check the repo had.
--
-- The real exposure is not local dev. It is that the cloud project cannot be
-- rebuilt from this repository. Recreate it — a new project, a region move, a
-- restore into a fresh instance — and every screen answers 401 with nothing in
-- the migrations to explain it.
--
-- ==============================================================================
-- WHY THIS GRANTS EVERYTHING RATHER THAN THE MINIMUM
-- ==============================================================================
--
-- These grants mirror what the cloud project already has, exactly. They are a
-- no-op there and they change no behaviour anywhere; the point is to write down
-- the state the app has always run in, so it survives being rebuilt.
--
-- Which means this is deliberately **not** the moment to tighten anything.
-- Every RLS policy in this schema was written against "the role can touch the
-- table, RLS decides which rows" (§5.0), and narrowing the grants would move
-- part of that decision into a second place — quietly, in the same commit that
-- was supposed to change nothing. If `anon` should lose INSERT on `expenses`,
-- that is a real argument and it deserves its own migration, its own reasoning
-- and its own suite-E rows.
--
-- The RPC grants are the opposite case and stay as they are: `EXECUTE` is
-- revoked from `anon` and granted to `authenticated` one function at a time,
-- because there the privilege *is* the authorization boundary.
--
-- `ALTER DEFAULT PRIVILEGES` at the end is what stops this recurring. Without
-- it, the next `CREATE TABLE` in a Phase 3 migration lands with the hardened
-- default and fails the same way, and the failure will look like an RLS bug.
-- ==============================================================================

GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;

GRANT SELECT, INSERT, UPDATE, DELETE
    ON ALL TABLES IN SCHEMA public
    TO anon, authenticated, service_role;

GRANT USAGE, SELECT
    ON ALL SEQUENCES IN SCHEMA public
    TO anon, authenticated, service_role;

-- Applies to whatever `postgres` creates in `public` from here on, which is
-- every future migration. Scoped to that role on purpose: it is the role
-- migrations run as, and the one whose default the hardening changed.
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES
    TO anon, authenticated, service_role;

ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
    GRANT USAGE, SELECT ON SEQUENCES
    TO anon, authenticated, service_role;

-- `private` is the helper schema behind the RLS policies (is_trip_member and
-- friends). It is deliberately NOT granted: `authenticated` has no USAGE on it,
-- which is why a SECURITY INVOKER function calling `private.*` fails 42501 —
-- the constraint that put the "shares add up" check in a trigger rather than in
-- create_expense. Granting USAGE here would quietly undo that reasoning.
