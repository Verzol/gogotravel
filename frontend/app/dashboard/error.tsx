"use client";

import { RouteError } from "@/components/shared/route-error";

export default function DashboardError(props: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <RouteError
      title="Your trips didn't load"
      description="We couldn't reach your trips right now. Try again in a moment."
      {...props}
    />
  );
}
