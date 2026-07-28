import type { Metadata } from "next";
import { MapPin } from "lucide-react";

import { AcceptInviteForm } from "@/components/members/accept-invite-form";
import { Logo } from "@/components/shared/logo";
import { ButtonLink } from "@/components/ui/button";
import { ROLE_LABELS, type TripRole } from "@/lib/auth/roles";
import { getInviteLanding } from "@/lib/data/invites";
import { formatDateRange } from "@/lib/format";

export const metadata: Metadata = { title: "Join a trip" };

/**
 * Invite landing (UC-08).
 *
 * proxy.ts sends signed-out visitors to /login?next=/join/<token> and back
 * again, so the token survives the round trip (PRD F3 AC2).
 */
export default async function JoinPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  const invite = await getInviteLanding(token);

  return (
    <div className="grid min-h-svh place-items-center px-4 py-10">
      <div className="grid w-full max-w-sm gap-5 text-center">
        <Logo href={null} className="justify-self-center" />

        {invite.outcome === "ok" && (
          <>
            <div className="grid gap-1.5">
              <p className="font-mono text-[0.6875rem] uppercase tracking-[0.14em] text-muted-foreground">
                You&rsquo;re invited to
              </p>
              <h1 className="font-display text-2xl font-semibold tracking-tight">
                {invite.trip.name}
              </h1>
              <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
                {invite.trip.destination && (
                  <span className="inline-flex items-center gap-1.5">
                    <MapPin className="size-3.5" aria-hidden />
                    {invite.trip.destination}
                  </span>
                )}
                <span className="tabular text-xs">
                  {formatDateRange(invite.trip.start_date, invite.trip.end_date)}
                </span>
              </div>
              <p className="pt-1 text-sm text-muted-foreground">
                You&rsquo;ll join as {ROLE_LABELS[invite.role as TripRole].toLowerCase()}.
              </p>
            </div>
            <AcceptInviteForm token={token} tripName={invite.trip.name} />
          </>
        )}

        {invite.outcome === "already-member" && (
          <Outcome
            title={<>You&rsquo;re already on this trip</>}
            body={`${invite.trip.name} is already in your trips — nothing to accept.`}
            action={
              <ButtonLink size="sm" href={`/trips/${invite.trip.id}/timeline`}>
                Open the trip
              </ButtonLink>
            }
          />
        )}

        {invite.outcome === "revoked" && (
          <Outcome
            title={<>This invite was revoked</>}
            body="The organizer turned this link off. Ask them for a new one."
          />
        )}

        {invite.outcome === "expired" && (
          <Outcome
            title={<>This invite has expired</>}
            body="Links can be set to expire. Ask the organizer for a fresh one."
          />
        )}

        {invite.outcome === "unknown" && (
          <Outcome
            title={<>This invite link isn&rsquo;t valid</>}
            body="Check you copied the whole link, or ask the organizer to send it again."
          />
        )}
      </div>
    </div>
  );
}

function Outcome({
  title,
  body,
  action,
}: {
  title: React.ReactNode;
  body: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="grid gap-4">
      <div className="grid gap-1.5">
        <h1 className="font-display text-xl font-semibold">{title}</h1>
        <p className="text-sm text-muted-foreground">{body}</p>
      </div>
      {action ?? (
        <ButtonLink
          variant="outline"
          size="sm"
          className="justify-self-center"
          href="/dashboard"
        >
          Back to your trips
        </ButtonLink>
      )}
    </div>
  );
}
