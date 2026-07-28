import type { Metadata } from "next";
import { Luggage, Plus } from "lucide-react";

import { EmptyState } from "@/components/shared/empty-state";
import { PageHeader } from "@/components/shared/page-header";
import { TripCard } from "@/components/trip/trip-card";
import { ButtonLink } from "@/components/ui/button";
import { displayNameOf } from "@/lib/auth/display";
import { getProfile } from "@/lib/auth/session";
import { listTrips } from "@/lib/data/trips";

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
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {trips.map((trip) => (
          <TripCard key={trip.id} trip={trip} />
        ))}
      </div>
    </div>
  );
}
