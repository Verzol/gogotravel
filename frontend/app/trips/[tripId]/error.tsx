"use client";

import { RouteError } from "@/components/shared/route-error";

export default function TripError(props: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <RouteError
      title="This trip didn't load"
      description="We couldn't reach the trip right now. Try again in a moment."
      {...props}
    />
  );
}
