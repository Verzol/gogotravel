"use client";

import { useTransition } from "react";
import { MoreHorizontal, Check, CircleDashed, CircleDot, Trash2 } from "lucide-react";
import { toast } from "sonner";

import { deleteActivity, setActivityStatus } from "@/app/actions/activities";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { STATUS_LABELS, type ActivityStatus } from "@/lib/auth/roles";
import { idleState, type FormState } from "@/lib/forms";

const STATUS_ICONS = {
  idea: CircleDashed,
  maybe: CircleDot,
  confirmed: Check,
} as const;

/** Per-activity actions. Only rendered for organizers and editors. */
export function ActivityMenu({
  tripId,
  activityId,
  title,
  status,
}: {
  tripId: string;
  activityId: string;
  title: string;
  status: ActivityStatus;
}) {
  const [pending, startTransition] = useTransition();

  function run(action: (p: FormState, f: FormData) => Promise<FormState>, fields: Record<string, string>) {
    const formData = new FormData();
    formData.set("tripId", tripId);
    formData.set("activityId", activityId);
    Object.entries(fields).forEach(([k, v]) => formData.set(k, v));

    startTransition(async () => {
      const result = await action(idleState, formData);
      if (result.error) toast.error(result.error);
      else if (result.message) toast.success(result.message);
    });
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            variant="ghost"
            size="icon-sm"
            disabled={pending}
            aria-label={`Actions for ${title}`}
          />
        }
      >
        <MoreHorizontal className="size-4" aria-hidden />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-44">
        {/* GroupLabel needs Menu.Group for its context, and the three status
            options are exactly what "Set status" is labelling. */}
        <DropdownMenuGroup>
          <DropdownMenuLabel>Set status</DropdownMenuLabel>
          {(Object.keys(STATUS_LABELS) as ActivityStatus[]).map((s) => {
            const Icon = STATUS_ICONS[s];
            return (
              <DropdownMenuItem
                key={s}
                disabled={s === status}
                onClick={() => run(setActivityStatus, { status: s })}
              >
                <Icon className="size-4" aria-hidden />
                {STATUS_LABELS[s]}
              </DropdownMenuItem>
            );
          })}
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuItem
          variant="destructive"
          onClick={() => run(deleteActivity, {})}
        >
          <Trash2 className="size-4" aria-hidden />
          Remove
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
