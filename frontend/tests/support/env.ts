/**
 * Test environment facts, in one place.
 *
 * Everything here is optional on purpose. A contributor with no Supabase
 * credentials should still be able to run `npm run test:e2e` and get a useful
 * result — the specs that need an account skip themselves rather than fail, so
 * a red run always means a real defect.
 */

export const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
export const ANON_KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "";

export type Role = "owner" | "editor" | "viewer";

export type Account = { email: string; password: string };

/** Reads E2E_OWNER_EMAIL / E2E_OWNER_PASSWORD and the editor/viewer twins. */
export function account(role: Role): Account | null {
  const email = process.env[`E2E_${role.toUpperCase()}_EMAIL`];
  const password = process.env[`E2E_${role.toUpperCase()}_PASSWORD`];
  return email && password ? { email, password } : null;
}

export const hasSupabase = Boolean(SUPABASE_URL && ANON_KEY);

/**
 * A JWT for one of the test accounts, obtained the same way the §2 curl snippet
 * in docs/05-Test-Plan.md does. Suite E needs raw tokens rather than a browser
 * session, because the whole point is to bypass the UI.
 */
export async function accessToken(role: Role): Promise<string | null> {
  const creds = account(role);
  if (!creds || !hasSupabase) return null;

  const response = await fetch(
    `${SUPABASE_URL}/auth/v1/token?grant_type=password`,
    {
      method: "POST",
      headers: { apikey: ANON_KEY, "Content-Type": "application/json" },
      body: JSON.stringify(creds),
    },
  );
  if (!response.ok) return null;
  const body = (await response.json()) as { access_token?: string };
  return body.access_token ?? null;
}

/** Headers for an anonymous PostgREST call — the caller in TC-E01..E03. */
export function anonHeaders(): Record<string, string> {
  return { apikey: ANON_KEY, "Content-Type": "application/json" };
}

/** Headers for an authenticated PostgREST call. */
export function authHeaders(token: string): Record<string, string> {
  return { ...anonHeaders(), Authorization: `Bearer ${token}` };
}
