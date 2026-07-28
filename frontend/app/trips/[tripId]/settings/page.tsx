import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { updateTrip } from "@/app/actions/trips";
import { PageHeader, SectionLabel } from "@/components/shared/page-header";
import { DeleteTripDialog } from "@/components/trip/delete-trip-dialog";
import { TripForm } from "@/components/trip/trip-form";
import { canManageTrip } from "@/lib/auth/roles";
import { getTripContext } from "@/lib/data/trips";

export const metadata: Metadata = { title: "Settings" };

export default async function TripSettingsPage({
  params,
}: {
  params: Promise<{ tripId: string }>;
}) {
  const { tripId } = await params;
  const { trip, role } = await getTripContext(tripId);

  // Editors and viewers have no business here, and shouldn't learn the page
  // exists — same reasoning as an unknown trip.
  if (!canManageTrip(role)) notFound();

  return (
    <div className="mx-auto grid w-full max-w-lg gap-8">
      <PageHeader
        title="Trip settings"
        description="Only you can change these. Everyone else sees the result."
      />

      <TripForm
        action={updateTrip}
        defaults={{
          tripId: trip.id,
          name: trip.name,
          destination: trip.destination ?? "",
          startDate: trip.start_date ?? "",
          endDate: trip.end_date ?? "",
          currency: trip.currency,
          description: trip.description ?? "",
        }}
        submitLabel="Save changes"
        pendingLabel="Saving"
      />

      <section className="grid gap-3 rounded-xl border border-destructive/25 bg-destructive/[0.03] p-4">
        <SectionLabel className="text-destructive">Danger zone</SectionLabel>
        <p className="text-xs text-muted-foreground">
          Shortening the dates removes the days that fall outside the new range,
          along with anything planned on them. You&rsquo;ll be asked to confirm
          before that happens.
        </p>
        <div className="justify-self-start pt-1">
          <DeleteTripDialog tripId={trip.id} tripName={trip.name} />
        </div>
      </section>
    </div>
  );
}
