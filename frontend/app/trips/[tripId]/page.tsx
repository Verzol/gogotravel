import { redirect } from "next/navigation";

/** The timeline is the default trip view (docs/03-Architecture.md §7). */
export default async function TripPage({
  params,
}: {
  params: Promise<{ tripId: string }>;
}) {
  const { tripId } = await params;
  redirect(`/trips/${tripId}/timeline`);
}
