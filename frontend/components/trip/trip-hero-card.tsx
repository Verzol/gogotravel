import Link from "next/link";
import { CalendarRange, MapPin, Users } from "lucide-react";

import { RoleBadge } from "@/components/shared/status-badge";
import { formatDateRange, pluralize } from "@/lib/format";
import { countdownLabel, tripPhase } from "@/lib/trips/schedule";
import type { TripSummary } from "@/lib/data/types";
import { cn } from "@/lib/utils";

/**
 * The one trip worth shouting about — whatever is happening now, or the next
 * one to leave.
 *
 * TripCard is deliberately quiet ("Quiet by design" in its own comment), and
 * that is right for a grid of six. It is wrong for the trip you are leaving on
 * in four days, which is the reason most people opened the app at all. This is
 * the same information, given the room to be read from across the table.
 *
 * The countdown is what makes the dashboard feel alive: it is different every
 * morning without anybody editing anything, which is the one thing a list of
 * trips can never do on its own.
 */
export function TripHeroCard({ trip }: { trip: TripSummary }) {
  const phase = tripPhase(trip);
  const countdown = countdownLabel(trip);
  const live = phase === "current";

  return (
    <Link
      href={`/trips/${trip.id}/timeline`}
      data-testid="trip-hero"
      className={cn(
        "group grid gap-4 rounded-2xl border bg-card p-5 shadow-xs transition-colors sm:p-6",
        live
          ? "border-primary/40 hover:border-primary/60"
          : "border-border hover:border-primary/40 focus-visible:border-primary/40",
      )}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="grid gap-1.5">
          {countdown && (
            <span
              className={cn(
                "inline-flex w-fit items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium",
                live
                  ? "bg-primary/10 text-primary"
                  : "bg-secondary text-secondary-foreground",
              )}
            >
              {live && (
                <span
                  className="size-1.5 rounded-full bg-primary"
                  aria-hidden
                />
              )}
              {countdown}
            </span>
          )}
          <h2 className="font-display text-2xl font-semibold leading-tight tracking-tight sm:text-3xl">
            {trip.name}
          </h2>
        </div>
        <RoleBadge role={trip.role} className="shrink-0" />
      </div>

      <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-sm text-muted-foreground">
        {trip.destination && (
          <span className="inline-flex items-center gap-1.5">
            <MapPin className="size-4" aria-hidden />
            {trip.destination}
          </span>
        )}
        <span className="tabular inline-flex items-center gap-1.5">
          <CalendarRange className="size-4" aria-hidden />
          {formatDateRange(trip.start_date, trip.end_date)}
        </span>
        <span className="inline-flex items-center gap-1.5">
          <Users className="size-4" aria-hidden />
          {pluralize(trip.memberCount, "member")}
        </span>
        {trip.dayCount > 0 && (
          <span className="tabular">{pluralize(trip.dayCount, "day")}</span>
        )}
      </div>
    </Link>
  );
}
