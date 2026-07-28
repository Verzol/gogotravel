"use client";

import { useState, useTransition } from "react";
import { MoreHorizontal, UserMinus } from "lucide-react";
import { toast } from "sonner";

import { removeMember, updateMemberRole } from "@/app/actions/members";
import { Button } from "@/components/ui/button";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { INVITABLE_ROLES, ROLE_LABELS, type TripRole } from "@/lib/auth/roles";
import { idleState } from "@/lib/forms";

/** Organizer-only controls on another member's row. */
export function MemberActions({
  tripId,
  memberId,
  name,
  role,
}: {
  tripId: string;
  memberId: string;
  name: string;
  role: TripRole;
}) {
  const [pending, startTransition] = useTransition();
  const [confirmOpen, setConfirmOpen] = useState(false);

  function changeRole(next: TripRole) {
    const formData = new FormData();
    formData.set("tripId", tripId);
    formData.set("memberId", memberId);
    formData.set("role", next);

    startTransition(async () => {
      const result = await updateMemberRole(idleState, formData);
      if (result.error) toast.error(result.error);
      else if (result.message) toast.success(`${name} is now a ${ROLE_LABELS[next].toLowerCase()}.`);
    });
  }

  function remove() {
    const formData = new FormData();
    formData.set("tripId", tripId);
    formData.set("memberId", memberId);

    startTransition(async () => {
      const result = await removeMember(idleState, formData);
      setConfirmOpen(false);
      if (result.error) toast.error(result.error);
      else toast.success(`${name} was removed from the trip.`);
    });
  }

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger
          render={
            <Button
              variant="ghost"
              size="icon-sm"
              disabled={pending}
              aria-label={`Manage ${name}`}
            />
          }
        >
          <MoreHorizontal className="size-4" aria-hidden />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-44">
          {/* GroupLabel reads its context from Menu.Group and throws without
              one; the role options are what the label describes. */}
          <DropdownMenuGroup>
            <DropdownMenuLabel>Change role</DropdownMenuLabel>
            {INVITABLE_ROLES.map((r) => (
              <DropdownMenuItem
                key={r}
                disabled={r === role}
                onClick={() => changeRole(r)}
              >
                {ROLE_LABELS[r]}
              </DropdownMenuItem>
            ))}
          </DropdownMenuGroup>
          <DropdownMenuSeparator />
          <DropdownMenuItem
            variant="destructive"
            onClick={() => setConfirmOpen(true)}
          >
            <UserMinus className="size-4" aria-hidden />
            Remove
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      <AlertDialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Remove {name} from this trip?</AlertDialogTitle>
            <AlertDialogDescription>
              They lose access straight away. Anything they added to the timeline
              stays, and so does their share of the budget.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep them</AlertDialogCancel>
            <AlertDialogAction
              onClick={remove}
              className="bg-destructive text-white hover:bg-destructive/90"
            >
              Remove
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
