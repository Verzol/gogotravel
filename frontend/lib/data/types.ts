import type { TripRole } from "@/lib/auth/roles";
import type { Tables } from "@/types/database";

/** A trip as the dashboard shows it: the row plus the viewer's own standing. */
export type TripSummary = Tables<"trips"> & {
  role: TripRole;
  memberCount: number;
  dayCount: number;
};

/** A trip page's context: the row, the viewer's role, and the roster. */
export type TripContext = {
  trip: Tables<"trips">;
  role: TripRole;
  members: MemberWithProfile[];
};

/** A membership joined to the profile it points at. */
export type MemberWithProfile = Tables<"trip_members"> & {
  user: Tables<"users">;
};

/** A day with its activities already sorted for the rail. */
export type DayWithActivities = Tables<"days"> & {
  activities: Tables<"activities">[];
};

/** An invite plus its derived state, so the UI never recomputes the rules. */
export type InviteWithState = Tables<"trip_invites"> & {
  state: "live" | "revoked" | "expired";
};
