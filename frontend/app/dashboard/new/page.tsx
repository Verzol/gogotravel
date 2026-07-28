import type { Metadata } from "next";
import { ArrowLeft } from "lucide-react";

import { PageHeader } from "@/components/shared/page-header";
import { TripForm } from "@/components/trip/trip-form";
import { ButtonLink } from "@/components/ui/button";
import { createTrip } from "@/app/actions/trips";

export const metadata: Metadata = { title: "Create a trip" };

export default function NewTripPage() {
  return (
    <div className="mx-auto grid w-full max-w-lg gap-6">
      <ButtonLink
        variant="ghost"
        size="sm"
        className="justify-self-start -ml-2 text-muted-foreground"
        href="/dashboard"
      >
        <ArrowLeft className="size-4" aria-hidden />
        Your trips
      </ButtonLink>

      <PageHeader
        title="Create a trip"
        description="One day is created for every date in the range, so the timeline is ready as soon as you are."
      />

      <TripForm
        action={createTrip}
        submitLabel="Create trip"
        pendingLabel="Creating"
      />
    </div>
  );
}
