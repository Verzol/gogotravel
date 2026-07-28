import type { Tables } from "@/types/database";

/**
 * Pure display helpers for profiles.
 *
 * Deliberately separate from lib/auth/session.ts: these are used by client
 * components, and session.ts imports next/headers, which cannot be bundled for
 * the browser.
 */

export type Profile = Tables<"users">;

/** Best-effort display name, falling back the same way the DB trigger does. */
export function displayNameOf(
  profile: Pick<Profile, "display_name" | "email"> | null,
  fallback = "Traveller",
): string {
  if (!profile) return fallback;
  return profile.display_name?.trim() || profile.email.split("@")[0] || fallback;
}

/** Two-letter initials for avatar fallbacks. */
export function initialsOf(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "??";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}
