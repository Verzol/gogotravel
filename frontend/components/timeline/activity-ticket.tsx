"use client";

import { memo } from "react";
import {
  CategoryBadge,
  StatusBadge,
  StatusStub,
} from "@/components/shared/status-badge";
import { ActivityQuickActions } from "@/components/timeline/activity-quick-actions";
import { ActivityTimeChip } from "@/components/timeline/activity-time-chip";
import {
  CATEGORY_LABELS,
  type ActivityStatus,
  type Category,
} from "@/lib/auth/roles";
import type { Activity } from "@/lib/timeline/reorder";
import { cn } from "@/lib/utils";

/**
 * One activity, as a ticket clipped to the day rail.
 *
 * The coloured stub on the left edge carries status, so a day can be read at a
 * glance without stopping to parse badges.
 *
 * `handle` is the drag grip, passed in rather than built here: whether a card
 * can be picked up — and how — is the rail's business (see draggable-ticket).
 */
export const ActivityTicket = memo(function ActivityTicket({
  activity,
  tripId,
  canEdit,
  siblings,
  handle,
}: {
  activity: Activity;
  tripId: string;
  canEdit: boolean;
  /** The rest of the container, so the time picker can warn about clashes. */
  siblings?: Activity[];
  handle?: React.ReactNode;
}) {
  const status = activity.status as ActivityStatus;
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
        <h4 className="min-w-0 text-sm font-medium leading-snug">
          {activity.title}
        </h4>

        <div className="mt-1 flex flex-wrap items-center gap-1.5">
          {/* The rail gutter carries the clock on wide screens, but it is
              hidden on phones and an untimed card has no gutter row at all —
              so the chip is where the time always lives, and where it is set. */}
          <ActivityTimeChip
            tripId={tripId}
            activityId={activity.id}
            title={activity.title}
            startTime={activity.start_time}
            endTime={activity.end_time}
            siblings={siblings}
            canEdit={canEdit}
          />
          <StatusBadge status={status} />
          {category && CATEGORY_LABELS[category] && (
            <CategoryBadge category={category} />
          )}

          {canEdit && (
            <ActivityQuickActions
              className="ml-auto"
              tripId={tripId}
              activity={activity}
            />
          )}
        </div>

        {activity.notes && (
          <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">
            {activity.notes}
          </p>
        )}
      </div>
    </article>
  );
});
