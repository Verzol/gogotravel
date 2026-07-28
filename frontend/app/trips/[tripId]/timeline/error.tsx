"use client";

import { RouteError } from "@/components/shared/route-error";

export default function TimelineError(props: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <RouteError
      title="The timeline didn't load"
      description="We couldn't fetch this trip's days. Try again — the plan itself is safe."
      {...props}
    />
  );
}
