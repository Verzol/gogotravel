import { NextResponse, type NextRequest } from "next/server";
import { createServerClient } from "@supabase/ssr";

import { claimsUnusable } from "@/lib/auth/claims";

/**
 * Session refresh + route protection.
 *
 * Next 16 renamed `middleware.ts` to `proxy.ts` (both filenames still resolve —
 * see node_modules/next/dist/lib/constants.js). If a future version drops the
 * old name, nothing here changes.
 */

/** Prefixes that require a signed-in user. */
const PROTECTED = ["/dashboard", "/trips", "/join"];

/** Auth pages a signed-in user has no reason to see. */
const AUTH_ROUTES = ["/login", "/signup"];

export async function proxy(request: NextRequest) {
  let response = NextResponse.next({ request });

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) =>
            request.cookies.set(name, value),
          );
          response = NextResponse.next({ request });
          cookiesToSet.forEach(({ name, value, options }) =>
            response.cookies.set(name, value, options),
          );
        },
      },
    },
  );

  // Do not put anything between createServerClient and this call — it is what
  // refreshes an expired token and writes the new cookies onto `response`.
  //
  // **That is still true of `getClaims()`, which is the only reason it could
  // replace `getUser()` here.** It reads the session first, and `getSession()`
  // compares `expires_at` against `EXPIRY_MARGIN_MS` and calls
  // `_callRefreshToken` when the token is stale — so the refresh, and the
  // `setAll` above that persists it, both still happen. A verification that
  // skipped the session read would have silently stopped renewing anybody's
  // login, and it would not have shown up until an hour into a session.
  //
  // What it no longer does is ask the Auth server: the signature is checked
  // against a cached JWKS instead, which is ~58ms per request that this route
  // used to pay on literally every navigation, image request and RSC fetch the
  // matcher below covers. See lib/auth/session.ts for the security trade.
  const { data } = await supabase.auth.getClaims();
  // A future-dated token verifies here and is refused by PostgREST, so it is
  // not a session — and this branch is the one that *must* agree with
  // lib/auth/session.ts. Left out, the proxy would read it as signed in and
  // bounce /login to /dashboard, where `requireUser` sends it straight back:
  // two redirects pointing at each other. See lib/auth/claims.ts.
  const user = data?.claims && !claimsUnusable(data.claims) ? data.claims : null;

  const { pathname, search } = request.nextUrl;

  if (!user && PROTECTED.some((p) => pathname.startsWith(p))) {
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    url.search = "";
    // Preserve where they were headed, including query string (PRD F1 AC3).
    url.searchParams.set("next", `${pathname}${search}`);
    return NextResponse.redirect(url);
  }

  if (user && AUTH_ROUTES.some((p) => pathname.startsWith(p))) {
    const url = request.nextUrl.clone();
    url.pathname = "/dashboard";
    url.search = "";
    return NextResponse.redirect(url);
  }

  return response;
}

export const config = {
  matcher: [
    /*
     * Everything except static assets and image files. `/` and `/share/*` are
     * matched so their sessions still refresh, but neither is protected.
     */
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)",
  ],
};
