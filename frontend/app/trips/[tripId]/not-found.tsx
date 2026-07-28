
import { ButtonLink } from "@/components/ui/button";
import { Logo } from "@/components/shared/logo";

/**
 * Shown when the trip doesn't exist *or* the viewer isn't a member.
 *
 * The two cases look identical on purpose — a 403 would confirm that a trip
 * with that id exists (docs/03-Architecture.md §5, "denials are invisible").
 */
export default function TripNotFound() {
  return (
    <div className="grid min-h-svh place-items-center px-4">
      <div className="grid max-w-sm gap-4 text-center">
        <Logo href="/dashboard" className="justify-self-center" />
        <div className="grid gap-1.5">
          <h1 className="font-display text-xl font-semibold">
            This trip isn&rsquo;t available
          </h1>
          <p className="text-sm text-muted-foreground">
            It may have been deleted, or you may not be a member. Ask the
            organizer for an invite link.
          </p>
        </div>
        <ButtonLink size="sm" className="justify-self-center" href="/dashboard">
          Back to your trips
        </ButtonLink>
      </div>
    </div>
  );
}
