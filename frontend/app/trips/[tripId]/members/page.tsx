import type { Metadata } from "next";

import { SectionLabel } from "@/components/shared/page-header";
import {
  AttendanceLabel,
  RoleBadge,
} from "@/components/shared/status-badge";
import { AttendanceControl } from "@/components/members/attendance-control";
import { InvitePanel } from "@/components/members/invite-panel";
import { LeaveTripButton } from "@/components/members/leave-trip-button";
import { MemberActions } from "@/components/members/member-actions";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import {
  canLeaveTrip,
  canManageTrip,
  type Attendance,
  type TripRole,
} from "@/lib/auth/roles";
import { displayNameOf, initialsOf } from "@/lib/auth/display";
import { requireUser } from "@/lib/auth/session";
import { getTripContext } from "@/lib/data/trips";
import { listInvites } from "@/lib/data/invites";

export const metadata: Metadata = { title: "Members" };

export default async function MembersPage({
  params,
}: {
  params: Promise<{ tripId: string }>;
}) {
  const { tripId } = await params;
  const [user, { role, members }] = await Promise.all([
    requireUser(),
    getTripContext(tripId),
  ]);
  const isOrganizer = canManageTrip(role);

  const me = members.find((m) => m.user_id === user.id);
  const invites = isOrganizer ? await listInvites(tripId) : [];

  return (
    <div className="grid gap-6">
      <section className="grid gap-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <SectionLabel>Who&rsquo;s coming</SectionLabel>
          {me && (
            <AttendanceControl
              tripId={tripId}
              attendance={me.attendance as Attendance}
            />
          )}
        </div>

        <ul className="grid gap-2">
          {members.map((member) => {
            const name = displayNameOf(member.user);
            const memberRole = member.role as TripRole;
            const isMe = member.user_id === user.id;

            return (
              <li
                key={member.id}
                data-testid="member-row"
                className="flex items-center gap-3 rounded-lg border border-border bg-card px-3 py-2.5"
              >
                <Avatar className="size-8 shrink-0">
                  <AvatarFallback className="bg-secondary text-xs font-medium text-secondary-foreground">
                    {initialsOf(name)}
                  </AvatarFallback>
                </Avatar>

                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium">
                    {name}
                    {isMe && (
                      <span className="ml-1.5 text-xs font-normal text-muted-foreground">
                        you
                      </span>
                    )}
                  </p>
                  <AttendanceLabel attendance={member.attendance as Attendance} />
                </div>

                <RoleBadge role={memberRole} />

                {/* Nobody can change their own role — the trip_members_guard
                    trigger blocks it in the database too (PRD F3 AC7). */}
                {isOrganizer && !isMe && (
                  <MemberActions
                    tripId={tripId}
                    memberId={member.id}
                    name={name}
                    role={memberRole}
                  />
                )}
              </li>
            );
          })}
        </ul>
      </section>

      {isOrganizer && <InvitePanel tripId={tripId} invites={invites} />}

      {canLeaveTrip(role) && <LeaveTripButton tripId={tripId} />}
    </div>
  );
}
