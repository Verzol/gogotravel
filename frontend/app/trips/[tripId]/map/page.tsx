import type { Metadata } from "next";
import { Map } from "lucide-react";

import { ComingSoon } from "@/components/shared/coming-soon";

export const metadata: Metadata = { title: "Map" };

/** F5 — the places table doesn't exist yet (docs/03-Architecture.md §8). */
export default function MapPage() {
  return (
    <ComingSoon
      icon={Map}
      title="The map lands in Phase 3"
      description="Pin the places you're going, then link them to items on the timeline so every activity knows where it happens."
      phase="Phase 3"
    />
  );
}
