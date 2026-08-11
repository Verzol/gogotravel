"use client";

import { useTransition } from "react";
import { Lock, LockOpen } from "lucide-react";
import { toast } from "sonner";

import { setBudgetClosed } from "@/app/actions/trips";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { formatShortDate } from "@/lib/format";
import { GENERIC_ERROR, idleState } from "@/lib/forms";

/**
 * The last step of a trip's money, which the screen could not say out loud.
 *
 * Everybody transfers what the settlement list asked for and ticks it off, and
 * then nothing changes: the quick-add box, the fund's top-up form and every
 * pencil stay exactly where they were, forever. "Done, nobody touch it" was the
 * one state the product had no way to be in.
 *
 * **It is one reversible timestamp, and that shapes the whole interaction.**
 * Nothing is archived and nothing is deleted, so this does not need the typed
 * confirmation `deleteTrip` earns — a sentence in a dialog is proportionate to
 * something a click can undo. Reopening is offered in the banner rather than
 * buried, because a closed book that is hard to reopen is a closed book people
 * are afraid to close.
 */
function useToggle(tripId: string, closing: boolean) {
  const [pending, startTransition] = useTransition();

  function run() {
    if (pending) return;

    const formData = new FormData();
    formData.set("tripId", tripId);
    formData.set("closed", closing ? "true" : "false");

    startTransition(async () => {
      const result = await setBudgetClosed(idleState, formData);
      if (result.ok) {
        if (result.message) toast.success(result.message);
        return;
      }
      toast.error(result.error ?? GENERIC_ERROR);
    });
  }

  return { pending, run };
}

/**
 * The way in, offered only once it is true.
 *
 * The page decides when: the trip is over and the settlement list is empty, so
 * there is genuinely nothing left to transfer. Offering this mid-trip would be
 * offering somebody a way to lock a book that is still being written in, and a
 * control that is usually wrong to press is a control people learn to ignore.
 */
export function CloseBookButton({ tripId }: { tripId: string }) {
  const { pending, run } = useToggle(tripId, true);

  return (
    <AlertDialog>
      <AlertDialogTrigger
        render={
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={pending}
            data-testid="close-book"
            className="justify-self-start text-xs text-muted-foreground"
          />
        }
      >
        <Lock className="size-3.5" aria-hidden />
        Close the book
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Close this trip&rsquo;s budget?</AlertDialogTitle>
          <AlertDialogDescription>
            Everything stays exactly as it is and stays readable — no more
            expenses, top-ups or transfers can be added until somebody reopens
            it. You can reopen it at any time.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Not yet</AlertDialogCancel>
          <AlertDialogAction disabled={pending} onClick={run}>
            Close it
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

/**
 * What a closed book looks like.
 *
 * Leads the rail rather than sitting at the bottom of it: every writing surface
 * on the page below has quietly gone, and a person who does not know why will
 * read that as broken. This is the explanation, and it arrives before the
 * absence does.
 */
export function ClosedBanner({
  tripId,
  closedOn,
  canReopen,
}: {
  tripId: string;
  /** The stored timestamp. Formatted as a calendar date — the time is noise. */
  closedOn: string;
  canReopen: boolean;
}) {
  const { pending, run } = useToggle(tripId, false);

  return (
    <section
      data-testid="budget-closed"
      className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-xl border border-border bg-muted/40 px-3 py-2.5"
    >
      <Lock className="size-4 shrink-0 text-muted-foreground" aria-hidden />
      <p className="min-w-0 flex-1 text-[0.8125rem]">
        <span className="font-medium">Budget closed</span>{" "}
        <span className="text-muted-foreground">
          on {formatShortDate(closedOn.slice(0, 10))}
        </span>
      </p>
      {canReopen && (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          disabled={pending}
          onClick={run}
          data-testid="reopen-book"
          className="h-7 px-2 text-xs"
        >
          <LockOpen className="size-3.5" aria-hidden />
          Reopen
        </Button>
      )}
    </section>
  );
}
