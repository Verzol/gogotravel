"use client";

import { StatusBadge, StatusStub } from "@/components/shared/status-badge";
import { ActivityMenu } from "@/components/timeline/activity-menu";
import {
  CATEGORY_LABELS,
  type ActivityStatus,
  type Category,
} from "@/lib/auth/roles";
import { formatTime } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { Tables } from "@/types/database";

/**
 * One activity, as a ticket clipped to the day rail.
 *
 * The coloured stub on the left edge carries status, so a day can be read at a
 * glance without stopping to parse badges.
 *
 * `handle` is the drag grip, passed in rather than built here: whether a card
 * can be picked up — and how — is the rail's business (see draggable-ticket).
 */
export function ActivityTicket({
  activity,
  tripId,
  canEdit,
  handle,
}: {
  activity: Tables<"activities">;
  tripId: string;
  canEdit: boolean;
  handle?: React.ReactNode;
}) {
  const status = activity.status as ActivityStatus;
  const time = formatTime(activity.start_time);
  const category = activity.category as Category | null;

  return (
    <article
      data-testid="activity-ticket"
      data-activity-id={activity.id}
      className={cn(
        "relative flex items-start gap-3 rounded-lg border border-border bg-card py-2.5 pl-4 pr-2 shadow-xs transition-colors",
        status === "idea" && "bg-card/60",
      )}
    >
      <StatusStub status={status} />
      {handle}

      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
          {/* Time repeats here for phones, where the rail gutter is hidden. */}
          {time && (
            <span className="tabular text-xs font-medium text-muted-foreground sm:hidden">
              {time}
            </span>
          )}
          <h4 className="min-w-0 text-sm font-medium leading-snug">
            {activity.title}
          </h4>
        </div>

        <div className="mt-1 flex flex-wrap items-center gap-1.5">
          <StatusBadge status={status} />
          {category && CATEGORY_LABELS[category] && (
            <span className="rounded-full border border-border px-2 py-0.5 text-[0.6875rem] text-muted-foreground">
              {CATEGORY_LABELS[category]}
            </span>
          )}
        </div>

        {activity.notes && (
          <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">
            {activity.notes}
          </p>
        )}
      </div>

      {canEdit && (
        <ActivityMenu
          tripId={tripId}
          activityId={activity.id}
          title={activity.title}
          status={status}
        />
      )}
    </article>
  );
}
