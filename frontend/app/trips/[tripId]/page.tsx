import type { Metadata } from "next";
import { CalendarRange, Clock3, Plus, Sparkles, UserPlus } from "lucide-react";

import { SectionLabel } from "@/components/shared/page-header";
import { AttendanceLabel } from "@/components/shared/status-badge";
import { AttendanceControl } from "@/components/members/attendance-control";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { ButtonLink } from "@/components/ui/button";
import { displayNameOf, initialsOf } from "@/lib/auth/display";
import { canManageTrip, toAttendance } from "@/lib/auth/roles";
import { requireUser } from "@/lib/auth/session";
import { getTripOverview } from "@/lib/data/overview";
import { getTripContext } from "@/lib/data/trips";
import { formatRelative, pluralize } from "@/lib/format";
import { countdownLabel, tripPhase } from "@/lib/trips/schedule";

export const metadata: Metadata = { title: "Overview" };

/**
 * The trip's front door.
 *
 * This route used to be a bare redirect to the timeline. It carries the three
 * things a timeline structurally cannot: **time**, **people**, and **change**.
 * A timeline is a list of intentions — it looks identical today and next week
 * unless somebody edits it. The countdown alone fixes most of that, because it
 * is different every morning without anyone touching the trip.
 *
 * The roster lives here rather than behind its own tab because glancing at who
 * is coming is an every-visit act, while managing them is a twice-a-trip one.
 * /trips/[tripId]/members kept the managing.
 */
export default async function TripOverviewPage({
  params,
}: {
  params: Promise<{ tripId: string }>;
}) {
  const { tripId } = await params;
  const [user, { trip, role, members }, { progress, recent }] = await Promise.all([
    requireUser(),
    getTripContext(tripId),
    getTripOverview(tripId),
  ]);

  const isOrganizer = canManageTrip(role);
  const me = members.find((m) => m.user_id === user.id);
  const countdown = countdownLabel(trip);
  const live = tripPhase(trip) === "current";

  return (
    <div className="grid gap-6">
      {countdown && (
        <section className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card px-4 py-3.5">
          <div className="flex items-center gap-2.5">
            <CalendarRange className="size-5 text-muted-foreground" aria-hidden />
            <span className="font-display text-xl font-semibold tracking-tight">
              {countdown}
            </span>
            {live && (
              <span
                className="size-2 rounded-full bg-primary"
                aria-label="Under way"
              />
            )}
          </div>
          <ButtonLink variant="outline" size="sm" href={`/trips/${tripId}/timeline`}>
            Open the timeline
          </ButtonLink>
        </section>
      )}

      <section className="grid gap-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <SectionLabel>Who&rsquo;s coming</SectionLabel>
          <div className="flex items-center gap-2">
            {me && (
              <AttendanceControl
                tripId={tripId}
                attendance={toAttendance(me.attendance)}
              />
            )}
            {isOrganizer && (
              // One tap to invite, which is the whole compensation for Members
              // no longer being a top-level tab (PRD F12 AC7).
              <ButtonLink variant="outline" size="sm" href={`/trips/${tripId}/members`}>
                <UserPlus className="size-4" aria-hidden />
                Invite
              </ButtonLink>
            )}
          </div>
        </div>

        <ul className="flex flex-wrap gap-2">
          {members.map((member) => {
            const name = displayNameOf(member.user);
            return (
              <li
                key={member.id}
                data-testid="overview-member"
                className="flex items-center gap-2 rounded-full border border-border bg-card py-1 pl-1 pr-3"
              >
                <Avatar className="size-7 shrink-0">
                  <AvatarFallback className="bg-secondary text-[0.625rem] font-medium text-secondary-foreground">
                    {initialsOf(name)}
                  </AvatarFallback>
                </Avatar>
                <span className="text-sm font-medium">{name}</span>
                <AttendanceLabel attendance={toAttendance(member.attendance)} />
              </li>
            );
          })}
        </ul>

        {progress.awaiting > 0 && (
          // The one line on this page that asks for something rather than
          // reporting it (PRD F12). Only computable because attendance is
          // nullable — while everyone defaulted to 'going' there was nobody to
          // be waiting on.
          <p className="text-xs text-muted-foreground" data-testid="overview-awaiting">
            <Clock3 className="mr-1 inline size-3.5" aria-hidden />
            {`Waiting on ${pluralize(progress.awaiting, "person", "people")} to say if they're coming.`}
          </p>
        )}

        <ButtonLink
          variant="ghost"
          size="sm"
          href={`/trips/${tripId}/members`}
          className="justify-self-start text-muted-foreground"
        >
          {`${pluralize(members.length, "member")} — manage`}
        </ButtonLink>
      </section>

      <section className="grid gap-3" data-testid="overview-progress">
        <SectionLabel>How full the plan is</SectionLabel>
        <div className="grid gap-3 sm:grid-cols-3">
          <Stat
            value={`${progress.daysPlanned}/${progress.totalDays}`}
            label="days with something planned"
          />
          <Stat
            value={`${progress.totalActivities}`}
            label={progress.totalActivities === 1 ? "activity" : "activities"}
          />
          <Stat
            value={`${progress.ideas}`}
            label="still just an idea"
            muted={progress.ideas === 0}
          />
        </div>
        {progress.unscheduled > 0 && (
          <p className="text-xs text-muted-foreground">
            <Sparkles className="mr-1 inline size-3.5" aria-hidden />
            {pluralize(progress.unscheduled, "idea")} with no day yet.
          </p>
        )}
      </section>

      <section className="grid gap-3">
        <SectionLabel>Recently</SectionLabel>
        {recent.length === 0 ? (
          <p className="rounded-lg border border-dashed border-border px-3 py-6 text-center text-sm text-muted-foreground">
            Nothing yet. Add something to the timeline and it shows up here.
          </p>
        ) : (
          <ul className="grid gap-1.5" data-testid="overview-recent">
            {recent.map((entry) => (
              <li
                key={`${entry.kind}-${entry.id}`}
                className="flex flex-wrap items-baseline gap-x-1.5 text-sm"
              >
                <span className="font-medium">{entry.who ?? "Someone"}</span>
                <span className="text-muted-foreground">{entry.what}</span>
                <span className="tabular text-xs text-muted-foreground/70">
                  &middot; {formatRelative(entry.at)}
                </span>
              </li>
            ))}
          </ul>
        )}
        {/*
          Deliberately not called "history" or "everything that happened". This
          is derived from created_at/created_by, so it can only ever show things
          that still exist — never a deletion, a rename, or a status change.
          See lib/data/overview.ts and PRD F12 AC4.
        */}
        <p className="text-xs text-muted-foreground/70">
          Shows what was added and who joined, newest first.
        </p>
      </section>

      {progress.totalActivities === 0 && (
        <ButtonLink size="sm" href={`/trips/${tripId}/timeline`} className="justify-self-start">
          <Plus className="size-4" aria-hidden />
          Start planning
        </ButtonLink>
      )}
    </div>
  );
}

function Stat({
  value,
  label,
  muted,
}: {
  value: string;
  label: string;
  muted?: boolean;
}) {
  return (
    <div className="grid gap-0.5 rounded-xl border border-border bg-card px-4 py-3">
      <span
        className={
          muted
            ? "tabular font-display text-2xl font-semibold text-muted-foreground"
            : "tabular font-display text-2xl font-semibold"
        }
      >
        {value}
      </span>
      <span className="text-xs text-muted-foreground">{label}</span>
    </div>
  );
}
