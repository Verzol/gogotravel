import type { Metadata } from "next";

import { Logo } from "@/components/shared/logo";
import { ButtonLink } from "@/components/ui/button";

export const metadata: Metadata = {
  title: "Shared trip",
  robots: { index: false, follow: false },
};

/**
 * The public read-only view (F8, Phase 4).
 *
 * This page must never touch the authenticated client. When it is built, it
 * reads through a sanitized SECURITY DEFINER projection keyed on the slug —
 * the base-table policies stay members-only, so an anonymous visitor never
 * selects a raw row (docs/03-Architecture.md §5).
 *
 * TODO(phase4): call the slug projection with createAnonClient() from
 * lib/supabase/server.ts. Until then every slug is treated as unpublished.
 */
export default async function SharePage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  await params;

  return (
    <div className="grid min-h-svh place-items-center px-4">
      <div className="grid max-w-sm gap-4 text-center">
        <Logo href={null} className="justify-self-center" />
        <div className="grid gap-1.5">
          <h1 className="font-display text-xl font-semibold">
            This trip isn&rsquo;t shared
          </h1>
          <p className="text-sm text-muted-foreground">
            The link may have been turned off, or the trip was never published.
            Ask whoever sent it for an up-to-date link.
          </p>
        </div>
        <ButtonLink
          variant="outline"
          size="sm"
          className="justify-self-center"
          href="/"
        >
          What is GoGoTravel?
        </ButtonLink>
      </div>
    </div>
  );
}
