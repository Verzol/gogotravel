import { MapPin, Settings } from "lucide-react";

import { RoleBadge } from "@/components/shared/status-badge";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { ButtonLink } from "@/components/ui/button";
import { displayNameOf, initialsOf } from "@/lib/auth/display";
import { canManageTrip, type TripRole } from "@/lib/auth/roles";
import type { MemberWithProfile } from "@/lib/data/types";
import { dayCount, formatDateRange, pluralize } from "@/lib/format";
import type { Tables } from "@/types/database";

export function TripHeader({
  trip,
  role,
  members,
}: {
  trip: Tables<"trips">;
  role: TripRole;
  members: MemberWithProfile[];
}) {
  const days = dayCount(trip.start_date, trip.end_date);
  const going = members.filter((m) => m.attendance === "going").length;

  return (
    <div className="mx-auto w-full max-w-5xl px-4 pb-4 pt-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 grid gap-1.5">
          <div className="flex items-center gap-2">
            <h1 className="font-display text-2xl font-semibold tracking-tight sm:text-3xl">
              {trip.name}
            </h1>
            <RoleBadge role={role} />
          </div>

          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
            {trip.destination && (
              <span className="inline-flex items-center gap-1.5">
                <MapPin className="size-3.5" aria-hidden />
                {trip.destination}
              </span>
            )}
            <span className="tabular text-xs">
              {formatDateRange(trip.start_date, trip.end_date)}
            </span>
            {days !== null && (
              <span className="tabular text-xs">{pluralize(days, "day")}</span>
            )}
            <span className="tabular text-xs">
              {pluralize(going, "person", "people")} going
            </span>
          </div>
        </div>

        <div className="flex items-center gap-3">
          <MemberStack members={members} />
          {canManageTrip(role) && (
            <ButtonLink
              variant="outline"
              size="sm"
              href={`/trips/${trip.id}/settings`}
            >
              <Settings className="size-4" aria-hidden />
              <span className="hidden sm:inline">Settings</span>
            </ButtonLink>
          )}
        </div>
      </div>
    </div>
  );
}

function MemberStack({ members }: { members: MemberWithProfile[] }) {
  const shown = members.slice(0, 4);
  const extra = members.length - shown.length;

  return (
    <div className="flex -space-x-2">
      {shown.map((m) => {
        const name = displayNameOf(m.user);
        return (
          <Avatar
            key={m.id}
            className="size-7 ring-2 ring-background"
            title={name}
          >
            <AvatarFallback className="bg-secondary text-[0.625rem] font-medium text-secondary-foreground">
              {initialsOf(name)}
            </AvatarFallback>
          </Avatar>
        );
      })}
      {extra > 0 && (
        <span className="grid size-7 place-items-center rounded-full bg-muted font-mono text-[0.625rem] font-medium text-muted-foreground ring-2 ring-background">
          +{extra}
        </span>
      )}
    </div>
  );
}
