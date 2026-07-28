-- ==============================================================================
-- Remove the RLS diagnostic aid
--
-- rls_diagnostics() was added in 20260727180000 to answer one question: what do
-- the stored policy expressions actually say, and what can this caller see
-- through them. It answered it (§5.4), so it goes.
--
-- Nothing it returned was secret, but it is still an RPC reachable by every
-- authenticated user that enumerates the authorization rules. That is a
-- reasonable thing to lend a debugging session and an unreasonable thing to
-- leave switched on.
--
-- To bring it back, restore the definition from 20260727180000.
-- ==============================================================================

DROP FUNCTION IF EXISTS public.rls_diagnostics();
