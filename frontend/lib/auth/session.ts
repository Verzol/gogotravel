import { cache } from "react";
import { redirect } from "next/navigation";
import type { User } from "@supabase/supabase-js";

import { createClient } from "@/lib/supabase/server";
import type { Profile } from "@/lib/auth/display";

export type { Profile };

/**
 * The signed-in user, or null. Never throws.
 *
 * `auth.getUser()` verifies the JWT against the Auth server over the network
 * every time it's called — unlike reading the session from cookies, which is
 * why it's the right call for anything security-sensitive, but also why
 * calling it once per helper (guard.ts, trips.ts, this file) turned one
 * request into three or four round trips to the same answer. `cache()` scopes
 * the memo to a single render/action, not across requests, so this stays as
 * fresh as calling it directly — it just stops repeating the same check.
 */
export const getUser = cache(async (): Promise<User | null> => {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  return user;
});

/**
 * The signed-in user, or a redirect to login carrying `next`.
 *
 * proxy.ts already blocks unauthenticated requests to protected routes; this is
 * the belt-and-braces check so a page is never rendered without a user, and so
 * TypeScript knows the user is non-null.
 */
export async function requireUser(next?: string): Promise<User> {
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
