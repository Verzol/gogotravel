import { createBrowserClient } from "@supabase/ssr";

import type { Database } from "@/types/database";

/**
 * Supabase client for client components.
 *
 * Reads only. Every mutation goes through a server action in `app/actions/` —
 * see docs/03-Architecture.md §7. The anon key is browser-safe; RLS still
 * applies to every query made with it.
 */
export function createClient() {
  return createBrowserClient<Database>(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
  );
}
