"use client";

import { useEffect } from "react";
import { TriangleAlert } from "lucide-react";

import { Button } from "@/components/ui/button";

/**
 * Shared body for every route's error.tsx.
 *
 * Errors say what happened and what to do next, in the interface's voice. The
 * raw message goes to the console, never on screen (PRD §6).
 */
export function RouteError({
  title = "This didn't load",
  description = "Something went wrong on our side. Try again — if it keeps happening, reload the page.",
  error,
  reset,
}: {
  title?: string;
  description?: string;
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <div className="grid place-items-center gap-3 rounded-xl border border-border bg-card px-6 py-12 text-center">
      <TriangleAlert className="size-6 text-muted-foreground" aria-hidden />
      <div className="grid gap-1">
        <p className="font-display text-base font-semibold">{title}</p>
        <p className="mx-auto max-w-sm text-sm text-muted-foreground">
          {description}
        </p>
      </div>
      <Button variant="outline" size="sm" onClick={reset}>
        Try again
      </Button>
    </div>
  );
}
