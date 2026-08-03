/**
 * The Overview read model.
 *
 * Nothing here needs a table that does not already exist. Every number is
 * derived from the Phase 1 spine, which is most of why this screen was cheap:
 * the countdown is arithmetic on `trips.start_date`, progress counts rows in
 * `days` and `activities`, and the recent list is `created_at` / `created_by`
 * read back in reverse.
 *
 * The honest limit of deriving it: **a derived feed can only show things that
 * still exist.** It knows an activity was added and who added it, because the
 * row carries that. It cannot know one was deleted, renamed, or moved from
 * idea to confirmed — those leave no trace once the value is overwritten. The
 * UI must therefore never call this "history" or "everything that happened";
 * see docs/02-PRD.md F12 AC4. A real `trip_events` table is the upgrade, and
 * it is worth building only once somebody is observed reading this list.
 */
import { displayNameOf } from "@/lib/auth/display";
import { getUser } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { describeCause } from "@/lib/forms";
import type { Tables } from "@/types/database";

export type PlanProgress = {
  /** Days that hold at least one activity. */
  daysPlanned: number;
  totalDays: number;
  /** Activities still sitting at `idea` — the group has not committed. */
  ideas: number;
  totalActivities: number;
  /** Ideas captured with no day yet. */
  unscheduled: number;
  /**
   * Members who joined and never said whether they are coming — a null
   * `attendance`. This is the one number on the page that asks for something
   * rather than summarising, and it was not computable before
   * 20260803090000_attendance_nullable.sql, when everyone defaulted to 'going'.
   */
  awaiting: number;
};

export type RecentEntry = {
  kind: "activity" | "member";
  id: string;
  /** What happened, already phrased: "added Chợ Đông Ba". */
  what: string;
  who: string | null;
  at: string;
};

export type TripOverview = {
  progress: PlanProgress;
  recent: RecentEntry[];
};

/** How many entries the recent list shows. Enough to feel alive, not a log. */
const RECENT_LIMIT = 6;

export async function getTripOverview(tripId: string): Promise<TripOverview> {
  const supabase = await createClient();
  const user = await getUser();

  const [
    { data: days, error: dayError },
    { data: activities, error: actError },
    { data: members, error: memberError },
  ] = await Promise.all([
    supabase.from("days").select("id").eq("trip_id", tripId),
    supabase
      .from("activities")
      .select("id, title, status, day_id, created_at, created_by")
      .eq("trip_id", tripId),
    // One roster read serves two answers: who is still to reply, and the names
    // the recent list puts against each entry.
    supabase
      .from("trip_members")
      .select("id, user_id, attendance, created_at, user:users(*)")
      .eq("trip_id", tripId),
  ]);

  if (dayError) console.error("[data:getTripOverview:days]", describeCause(dayError));
  if (actError) console.error("[data:getTripOverview:activities]", describeCause(actError));
  if (memberError) console.error("[data:getTripOverview:members]", describeCause(memberError));

  const allDays = days ?? [];
  const allActivities = activities ?? [];
  const allMembers = members ?? [];

  // Counted in JS rather than asked of PostgREST: the numbers all come off one
  // already-fetched list, and a per-count round trip to Singapore for each
  // would cost more than the loop ever will at trip scale.
  const plannedDayIds = new Set(
    allActivities.map((a) => a.day_id).filter((id): id is string => id !== null),
  );

  const progress: PlanProgress = {
    daysPlanned: plannedDayIds.size,
    totalDays: allDays.length,
    ideas: allActivities.filter((a) => a.status === "idea").length,
    totalActivities: allActivities.length,
    unscheduled: allActivities.filter((a) => a.day_id === null).length,
    awaiting: allMembers.filter((m) => m.attendance === null).length,
  };

  const recent = buildRecent(allMembers, allActivities, user?.id ?? null);

  return { progress, recent };
}

type ActivityRow = Pick<
  Tables<"activities">,
  "id" | "title" | "created_at" | "created_by"
>;

// `user` stays untyped here: it is a PostgREST embed, and the cast below is
// the same one this code has always made.
type MemberRow = Pick<Tables<"trip_members">, "id" | "user_id" | "created_at"> & {
  user: unknown;
};

function buildRecent(
  members: MemberRow[],
  activities: ActivityRow[],
  viewerId: string | null,
): RecentEntry[] {
  const nameById = new Map<string, string>();
  for (const member of members) {
    const profile = member.user as Tables<"users"> | null;
    if (!profile) continue;
    // "You added Chợ Đông Ba" reads better than your own name, and it is the
    // cheapest way to make the list feel like it is about people.
    nameById.set(
      member.user_id,
      member.user_id === viewerId ? "You" : displayNameOf(profile),
    );
  }

  const entries: RecentEntry[] = [
    ...activities.map((activity) => ({
      kind: "activity" as const,
      id: activity.id,
      what: `added ${activity.title}`,
      // Null when the author left the trip: created_by is ON DELETE SET NULL,
      // so the activity outlives them. "Someone" is honest; inventing a name
      // or hiding the entry would both be worse.
      who: activity.created_by ? (nameById.get(activity.created_by) ?? null) : null,
      at: activity.created_at,
    })),
    ...members.map((member) => ({
      kind: "member" as const,
      id: member.id,
      what: "joined the trip",
      who: nameById.get(member.user_id) ?? null,
      at: member.created_at,
    })),
  ];

  return entries
    .sort((a, b) => b.at.localeCompare(a.at))
    .slice(0, RECENT_LIMIT);
}
