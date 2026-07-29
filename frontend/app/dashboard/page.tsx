import type { Metadata } from "next";
import { Luggage, Plus } from "lucide-react";

import { EmptyState } from "@/components/shared/empty-state";
import { PageHeader, SectionLabel } from "@/components/shared/page-header";
import { TripCard } from "@/components/trip/trip-card";
import { TripHeroCard } from "@/components/trip/trip-hero-card";
import { ButtonLink } from "@/components/ui/button";
import { displayNameOf } from "@/lib/auth/display";
import { getProfile } from "@/lib/auth/session";
import { listTrips } from "@/lib/data/trips";
import { groupTrips } from "@/lib/trips/schedule";
import { pluralize } from "@/lib/format";

export const metadata: Metadata = { title: "Your trips" };

export default async function DashboardPage() {
  const [trips, profile] = await Promise.all([listTrips(), getProfile()]);
  const firstName = displayNameOf(profile).split(" ")[0];

  if (trips.length === 0) {
    return (
      <div className="grid gap-6">
        <PageHeader title={`Hi ${firstName}`} />
        <EmptyState
          icon={Luggage}
          title="Create your first trip"
          description="Pick a destination and some dates. GoGoTravel builds the day-by-day timeline, and everyone you invite fills it in with you."
          action={
            <ButtonLink size="sm" href="/dashboard/new">
              <Plus className="size-4" aria-hidden />
              Create a trip
            </ButtonLink>
          }
        />
      </div>
    );
  }

  // Whatever is happening now, or leaves next, gets the loud card; the rest
  // stay in the quiet grid; anything finished folds away. See lib/trips/schedule.ts.
  const { lead, rest, past } = groupTrips(trips);

  return (
    <div className="grid gap-6">
      <PageHeader
        title="Your trips"
        description="Everything you're planning, and everything you've been invited to."
        action={
          <ButtonLink size="sm" href="/dashboard/new">
            <Plus className="size-4" aria-hidden />
            Create a trip
          </ButtonLink>
        }
      />

      {lead && <TripHeroCard trip={lead} />}

      {rest.length > 0 && (
        <section className="grid gap-3">
          {/* Only worth a heading when something above it needs separating. */}
          {lead && <SectionLabel>Also planned</SectionLabel>}
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {rest.map((trip) => (
              <TripCard key={trip.id} trip={trip} />
            ))}
          </div>
        </section>
      )}

      {past.length > 0 && (
        // Collapsed, not hidden: finished trips are where the receipts and the
        // itinerary live, so they have to stay reachable — they just should not
        // compete with the trip you are about to leave on.
        <details className="group grid gap-3">
          <summary className="font-mono text-[0.6875rem] font-medium uppercase tracking-[0.14em] text-muted-foreground marker:content-[''] hover:text-foreground">
            {pluralize(past.length, "past trip")}
            <span aria-hidden className="ml-1.5 inline-block transition-transform group-open:rotate-90">
              &rsaquo;
            </span>
          </summary>
          <div className="grid gap-3 pt-3 sm:grid-cols-2 lg:grid-cols-3">
            {past.map((trip) => (
              <TripCard key={trip.id} trip={trip} />
            ))}
          </div>
        </details>
      )}
    </div>
  );
}
