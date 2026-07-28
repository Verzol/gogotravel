import { AppHeader } from "@/components/shared/app-header";
import { TripHeader } from "@/components/trip/trip-header";
import { TripNav } from "@/components/trip/trip-nav";
import { getTripContext } from "@/lib/data/trips";

export default async function TripLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ tripId: string }>;
}) {
  const { tripId } = await params;
  const { trip, role, members } = await getTripContext(tripId);

  return (
    <div className="flex min-h-svh flex-col">
      <AppHeader />
      <TripHeader trip={trip} role={role} members={members} />
      <TripNav tripId={tripId} />
      {/* pb-24 on mobile keeps content clear of the fixed bottom tab bar. */}
      <main className="mx-auto w-full max-w-5xl flex-1 px-4 pb-24 pt-5 sm:pb-10">
        {children}
      </main>
    </div>
  );
}
