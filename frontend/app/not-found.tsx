"use client";

import { usePathname } from "next/navigation";

import { ButtonLink } from "@/components/ui/button";
import { Logo } from "@/components/shared/logo";

/**
 * The app's only 404 boundary.
 *
 * It lives at the root rather than under `trips/[tripId]/` because the root is
 * the only boundary a layout's `notFound()` can reach: a layout is not covered
 * by its own sibling not-found.tsx, and it is not covered by one placed a
 * segment up either. Gating in the pages instead would reach a nested
 * boundary, but answer **200** — the trip layout renders first and commits the
 * response before the page ever throws. TC-B17 asserts both halves.
 *
 * So the trip case has to be told apart here, from the path. It is the one 404
 * with something useful to say: the trip may well exist and simply not be
 * yours, and the way in is an invite rather than a corrected URL.
 */
export default function NotFound() {
  const pathname = usePathname();
  const isTrip = pathname?.startsWith("/trips/") ?? false;

  return (
    <div className="grid min-h-svh place-items-center px-4">
      <div className="grid max-w-sm gap-4 text-center">
        <Logo href="/dashboard" className="justify-self-center" />
        <div className="grid gap-1.5">
          <h1 className="font-display text-xl font-semibold">
            {isTrip
              ? "This trip isn’t available"
              : "This page isn’t available"}
          </h1>
          <p className="text-sm text-muted-foreground">
            {isTrip
              ? // Deliberately ambiguous between "deleted" and "not yours".
                // Distinguishing them would confirm the trip exists
                // (docs/03-Architecture.md §5, "denials are invisible").
                "It may have been deleted, or you may not be a member. Ask the organizer for an invite link."
              : "The link may be wrong, or whatever it pointed at may be gone."}
          </p>
        </div>
        <ButtonLink size="sm" className="justify-self-center" href="/dashboard">
          Back to your trips
        </ButtonLink>
      </div>
    </div>
  );
}
