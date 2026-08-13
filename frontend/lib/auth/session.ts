import { cache } from "react";
import { redirect } from "next/navigation";

import { createClient } from "@/lib/supabase/server";
import { claimsUnusable } from "@/lib/auth/claims";
import type { Profile } from "@/lib/auth/display";

export type { Profile };

/**
 * Who is signed in, as far as this request is concerned.
 *
 * Deliberately not `User` from `@supabase/supabase-js`. That type is what the
 * Auth server returns, and nothing here asks the Auth server any more — see
 * `getUser` below. Everything in the app reads `.id`; `email` is carried
 * because the JWT already holds it and a round trip to fetch it would undo the
 * point.
 */
export type SessionUser = {
  id: string;
  email: string | null;
};

/**
 * The signed-in user, or null. Never throws.
 *
 * **This verifies the JWT locally and does not call the Auth server**
 * (2026-08-10). `auth.getClaims()` checks the signature against the project's
 * public key, fetched once from `/auth/v1/.well-known/jwks.json` and cached for
 * ten minutes in a module-level map that every client in the process shares —
 * which is what makes it safe to keep constructing one client per request the
 * way `lib/supabase/server.ts` does.
 *
 * It replaced `auth.getUser()`, which asked the Auth server on every call.
 * Measured against the *local* stack, so this is processing rather than
 * network: `getUser()` 57.9ms median, `getClaims()` 0.5ms. The app pays this
 * twice per request — here and in `proxy.ts` — so it was ~115ms of a ~300ms
 * production page and the largest single item on it.
 *
 * `cache()` still earns its place: it stops the memo repeating within one
 * render, which matters less now but costs nothing. It cannot dedupe across the
 * proxy boundary, which is why `proxy.ts` has its own call.
 *
 * **The security trade, stated plainly.** `getUser()` asked the Auth server, so
 * a deleted or banned account stopped working within milliseconds. A locally
 * verified signature keeps working until the token expires — `jwt_expiry` is
 * 3600, so up to an hour. Three things make that acceptable here and one of
 * them is the reason to re-read this note before relying on it:
 *
 *   1. The product has no account-level revocation. There is no ban, no admin
 *      disable, no delete-this-person. **Building one means revisiting this.**
 *   2. Removing somebody from a *trip* is unaffected. RLS re-evaluates
 *      membership on every query, so a removed member's next read returns
 *      nothing regardless of how old their token is.
 *   3. Signing out clears the cookie, so the browser loses the token
 *      immediately. The window only matters for a token somebody already holds
 *      somewhere else.
 *
 * Asymmetric signing keys were already enabled on both projects — access tokens
 * come back `alg: ES256` with a `kid` matching the published JWKS. Nothing had
 * to change on the dashboard for this; the keys were there and the code was
 * still making the network call.
 */
export const getUser = cache(async (): Promise<SessionUser | null> => {
  const supabase = await createClient();
  const { data, error } = await supabase.auth.getClaims();

  // No session, a signature that does not verify, or a refresh that failed
  // because the token was revoked — all of them mean "not signed in" here, and
  // none of them is worth distinguishing to a caller whose next move is a
  // redirect to login either way.
  if (error || !data?.claims?.sub) return null;

  // A token that verifies but is future-dated is not a usable session: it
  // passes here and PostgREST rejects it with PGRST303, so the page renders
  // and every query behind it 401s. `proxy.ts` runs the same check, and it has
  // to — see lib/auth/claims.ts for why one of the two is worse than neither.
  if (claimsUnusable(data.claims)) return null;

  const { sub, email } = data.claims;
  return { id: sub, email: typeof email === "string" ? email : null };
});

/**
 * The signed-in user, or a redirect to login carrying `next`.
 *
 * proxy.ts already blocks unauthenticated requests to protected routes; this is
 * the belt-and-braces check so a page is never rendered without a user, and so
 * TypeScript knows the user is non-null.
 */
export async function requireUser(next?: string): Promise<SessionUser> {
  const user = await getUser();
  if (!user) {
    redirect(next ? `/login?next=${encodeURIComponent(next)}` : "/login");
  }
  return user;
}

/** The `public.users` profile row, populated by the handle_new_user trigger. */
export async function getProfile(): Promise<Profile | null> {
  const user = await getUser();
  if (!user) return null;

  const supabase = await createClient();
  const { data } = await supabase
    .from("users")
    .select("*")
    .eq("id", user.id)
    .maybeSingle();

  return data;
}
