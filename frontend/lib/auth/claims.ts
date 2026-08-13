/**
 * The one thing `getClaims()` does not check, checked here.
 *
 * `supabase.auth.getClaims()` verifies the signature against the cached JWKS
 * and enforces `exp` and `nbf`. It does **not** look at `iat` — jose only
 * validates that when it is given a `maxTokenAge`. PostgREST *does* look at it,
 * and answers `PGRST303 "JWT issued at future"`.
 *
 * So the two disagree about the same token, and the shape of the disagreement
 * is the worst one available: the app believes the session is fine, renders the
 * whole page, and every query behind it comes back 401 — an empty screen and a
 * red console line rather than anything a person can act on.
 *
 * It turned up on the local stack after a Windows sleep/resume moved the Docker
 * clock backwards. Tokens minted before the jump kept their old `iat` and
 * stayed future-dated for the rest of their hour, because supabase-js refreshes
 * on `exp` and has no reason to touch a token that has not expired yet.
 *
 * **This module is deliberately dependency-free**, because both callers need it
 * and they run in different places: `lib/auth/session.ts` on the server and
 * `proxy.ts` in the middleware runtime. It cannot pull in `react`'s `cache` or
 * `next/navigation`.
 *
 * **Both callers must use it, and that is not tidiness.** With the check in the
 * page path alone, the proxy still reads a future-dated token as a signed-in
 * user — so it bounces `/login` to `/dashboard`, `requireUser` there sends you
 * back to `/login`, and the two redirect at each other forever. One of the two
 * having the check is worse than neither having it.
 */

/**
 * How far ahead of us a token's `iat` may sit before we stop believing it.
 *
 * Not zero. Two machines are involved even on a laptop — Next on the host,
 * GoTrue in Docker — and a second or two of drift between them is ordinary and
 * harmless. Sixty seconds is comfortably above that and comfortably below the
 * kind of jump (a resume from sleep, a container clock reset) this exists to
 * catch.
 */
const IAT_LEEWAY_SECONDS = 60;

/**
 * How far in the future this token claims to have been issued, in seconds, or
 * 0 when it is not future-dated at all.
 *
 * Returns the number rather than a boolean so the caller can put it in the log
 * line: "3612s in the future" points straight at a clock, where "invalid
 * session" starts another debugging session.
 */
export function futureIssuedSkew(claims: { iat?: unknown } | null): number {
  const iat = claims?.iat;
  if (typeof iat !== "number") return 0;

  const skew = iat - Math.floor(Date.now() / 1000);
  return skew > IAT_LEEWAY_SECONDS ? skew : 0;
}

/**
 * True when a token verifies but is not usable against PostgREST.
 *
 * Callers treat this exactly like "not signed in", which routes it through the
 * redirect that already exists instead of inventing a second path. It cannot
 * loop: signing in again mints a token from the same clock PostgREST reads, so
 * a fresh one is only future-dated if this host is more than a minute *behind*
 * the container — a broken machine, and a login screen with the line below in
 * the log is a better place to find that out than a page of missing data.
 */
export function claimsUnusable(claims: { iat?: unknown } | null): boolean {
  const skew = futureIssuedSkew(claims);
  if (skew === 0) return false;

  console.error(
    `[auth] token issued ${skew}s in the future — PostgREST rejects these with PGRST303. Check the clock on the Supabase container against this host.`,
  );
  return true;
}
