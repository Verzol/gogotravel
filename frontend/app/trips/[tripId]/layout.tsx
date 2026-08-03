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
  // The gate stays here rather than in each page, because a page-level
  // notFound() renders under this layout — which has already committed a 200
  // by then. The boundary that catches this throw is app/trips/not-found.tsx,
  // one segment up; see getTripContext.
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
