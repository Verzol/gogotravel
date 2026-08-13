"use client";

import { useState, useTransition } from "react";
import { Check, ChevronDown, Undo2 } from "lucide-react";
import { toast } from "sonner";

import { deleteSettlement, recordSettlement } from "@/app/actions/settlements";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { displayNameOf, initialsOf } from "@/lib/auth/display";
import type { BalanceBreakdown } from "@/lib/data/expenses";
import type { MemberBalance, RecordedSettlement } from "@/lib/data/types";
import { FUND_ID } from "@/lib/settlement";
import { formatCents, formatShortDate } from "@/lib/format";
import { idleState } from "@/lib/forms";
import { GENERIC_ERROR } from "@/lib/forms";
import { cn } from "@/lib/utils";

/**
 * One line per person: what they still owe, or what they are owed back.
 *
 * **This was three lists and is now one (2026-08-11).** There was a balance
 * table, under it a list of suggested person-to-person transfers, and under
 * that a list of transfers already made — three ways of saying the same thing,
 * stacked, none of which answered the question anybody opens this panel with:
 * *how much do I have to hand over, and to whom.* You had to read a table,
 * find your own name in a second list, and check you were not in the third.
 *
 * **Everyone settles with the pot, and only with the pot.** That is a real
 * change to what the screen proposes, not a re-skin of it: the old list came
 * from `calculateSettlements`, which simplifies the debt graph into the fewest
 * possible transfers and will therefore tell you to pay somebody you never
 * borrowed from. Fewer transfers is the wrong thing to optimise for a group
 * trip that already has a pot — it costs one clause of explanation per row
 * ("why am I paying Binh? I never owed Binh") to save a bank transfer that
 * takes ten seconds. Against the fund, every row reads the same way and nobody
 * has to remember a pairing: **short, you top the pot up; out of pocket, the
 * pot pays you back.**
 *
 * The arithmetic needs nothing new, which is the tell that it was the right
 * shape all along. `FUND_ID` is already an ordinary id in the balance map (see
 * lib/settlement.ts), balances already sum to zero across everybody including
 * the fund, so "each person's net, settled against the fund" is a complete
 * settlement by construction: pay in every negative, pay out every positive,
 * and the fund lands on zero. `calculateSettlements` is untouched and still
 * guards its invariants — it is simply not what this panel draws any more.
 *
 * **A recorded settlement is still a pair of entries, not a flag.** Marking a
 * row as paid writes a `settlements` row between that person and the fund; the
 * balance map absorbs it on the next read and the row goes quiet because its
 * net has moved, not because anything remembered a button was pressed. That is
 * why the undo lives in the row's own detail: the history folded into the
 * person it is about instead of standing as a third list.
 */
export function BalancePanel({
  tripId,
  balances,
  recorded,
  breakdown,
  currency,
  viewerId,
  isOrganizer,
  closed,
}: {
  tripId: string;
  balances: MemberBalance[];
  recorded: RecordedSettlement[];
  breakdown: Record<string, BalanceBreakdown>;
  currency: string;
  /** Marked in the list, so a person finds their own row without reading names. */
  viewerId?: string;
  isOrganizer: boolean;
  /**
   * The book has been closed, so nothing here writes any more.
   *
   * Folded into the permission flag rather than checked separately: the
   * question a control asks itself is "may I be pressed", and a closed book is
   * one more reason the answer is no. Everything stays readable.
   */
  closed: boolean;
}) {
  const [open, setOpen] = useState<string | null>(null);

  return (
    <ul className="grid gap-1.5" data-testid="balance-list">
      {balances.map((balance) => (
        <PersonRow
          key={balance.userId}
          tripId={tripId}
          balance={balance}
          lines={breakdown[balance.userId]}
          recorded={recorded.filter(
            (transfer) =>
              transfer.from_user_id === balance.userId ||
              transfer.to_user_id === balance.userId,
          )}
          currency={currency}
          isViewer={balance.userId === viewerId}
          open={open === balance.userId}
          onOpenChange={(next) => setOpen(next ? balance.userId : null)}
          // Your own, or anybody's if you are the organizer — the fund cannot
          // speak for itself, so somebody has to be able to say the pot paid
          // out. Both ends of the transfer were there either way.
          canRecord={!closed && (isOrganizer || balance.userId === viewerId)}
        />
      ))}
    </ul>
  );
}

/**
 * One person's standing, and the one thing they have to do about it.
 *
 * The sentence leads and the working sits under it, the same way the expense
 * row puts its total on the first line and `price × qty` on the second. "paid
 * ₫1,200,000 · owed ₫600,000" is what lets somebody check the number against
 * their own memory rather than believe it, which is the whole reason debt
 * simplification was rejected upstream of here.
 */
function PersonRow({
  tripId,
  balance,
  lines,
  recorded,
  currency,
  isViewer,
  open,
  onOpenChange,
  canRecord,
}: {
  tripId: string;
  balance: MemberBalance;
  lines: BalanceBreakdown | undefined;
  recorded: RecordedSettlement[];
  currency: string;
  isViewer: boolean;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  canRecord: boolean;
}) {
  const [pending, startTransition] = useTransition();

  const name = displayNameOf(balance.user);
  // Out of pocket: they fronted more than their share, so the pot owes them.
  const owedBack = balance.net > 0;
  const amount = Math.abs(balance.net);
  const square = balance.net === 0;

  const expandable =
    (lines?.paid.length ?? 0) > 0 ||
    (lines?.owed.length ?? 0) > 0 ||
    recorded.length > 0;

  function settle() {
    if (pending) return;

    const formData = new FormData();
    formData.set("tripId", tripId);
    // The fund is the counterparty in both directions, which is the whole
    // model: short, you pay in; out of pocket, the pot pays you out.
    formData.set("from", owedBack ? FUND_ID : balance.userId);
    formData.set("to", owedBack ? balance.userId : FUND_ID);
    // The exact outstanding figure, not a typed one. A partial payment is a
    // different gesture and would need its own field; the common case is "I
    // sent what the row said" and asking for it again is a way to get it wrong.
    formData.set("amount", String(amount / 100));

    startTransition(async () => {
      const result = await recordSettlement(idleState, formData);
      if (result.ok) {
        if (result.message) toast.success(result.message);
        return;
      }
      toast.error(result.error ?? GENERIC_ERROR);
    });
  }

  return (
    <li
      data-testid="balance-row"
      data-settled={square ? "true" : undefined}
      data-direction={square ? undefined : owedBack ? "owed" : "owes"}
      className={cn(
        "grid gap-1.5 rounded-lg border bg-card px-2.5 py-2",
        isViewer ? "border-primary/40" : "border-border",
      )}
    >
      <div className="flex items-start gap-2">
        <Avatar className="size-7 shrink-0">
          <AvatarFallback className="bg-secondary text-[0.625rem] font-medium text-secondary-foreground">
            {initialsOf(name)}
          </AvatarFallback>
        </Avatar>

        <div className="grid min-w-0 flex-1 gap-0.5">
          <p className="min-w-0 truncate text-sm font-medium">
            {isViewer ? "You" : name}
          </p>

          {/* The instruction, in words. A signed number on its own needs a
              legend to read; "needs to pay ₫600,000 into the pot" needs
              nothing, and it is the sentence a spreadsheet cannot produce. */}
          <p
            data-testid="balance-instruction"
            className={cn(
              "text-[0.9375rem] font-semibold",
              square
                ? "text-muted-foreground"
                : owedBack
                  ? "text-status-confirmed"
                  : "text-destructive",
            )}
          >
            {square ? (
              "All square"
            ) : (
              <>
                {owedBack ? "Gets back " : "Needs to pay "}
                <span className="tabular">{formatCents(amount, currency)}</span>
              </>
            )}
          </p>

          {/* The working. `settled` only appears once somebody has actually
              transferred something — on most trips it is zero and a permanent
              "settled 0.00" would be three words of noise. */}
          <button
            type="button"
            onClick={() => onOpenChange(!open)}
            aria-expanded={open}
            disabled={!expandable}
            data-testid="balance-detail-toggle"
            aria-label={`What ${isViewer ? "you" : name} paid and owe`}
            className="tabular flex cursor-pointer items-center gap-1 text-left text-xs text-muted-foreground hover:text-foreground disabled:cursor-default"
          >
            <span>
              {!square &&
                (owedBack
                  ? `the pot pays ${isViewer ? "you" : "them"} · `
                  : "into the pot · ")}
              paid {formatCents(balance.paid, currency)} · owed{" "}
              {formatCents(balance.owed, currency)}
              {balance.settled !== 0 && (
                <> · settled {formatCents(balance.settled, currency)}</>
              )}
            </span>
            {expandable && (
              <ChevronDown
                aria-hidden
                className={cn("size-3 transition-transform", open && "rotate-180")}
              />
            )}
          </button>
        </div>
      </div>

      {/* **The bank QR was here and is parked (2026-08-13).** A "Pay by QR"
          toggle sat beside this button, drawing a VietQR for whoever the pot
          was paying out. It is off the screen rather than deleted: the encoder
          (lib/budget/vietqr.ts), the renderer (lib/budget/qr.ts), the
          `payment_details` table and `savePaymentDetails` are all still in the
          tree and none of them lost a row. Bringing it back is rendering three
          components again. See the two "Getting money back" rows in
          docs/GoGoTravel-Scope.csv for what is on hold and why.

          It went as a pair with the field that fed it, and that pairing is the
          point: a QR toggle with no way left to store an account is a control
          that can never light up. Half of this feature on screen is worse than
          none of it. */}
      {!square && canRecord && (
        <div className="flex flex-wrap items-center gap-1.5">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={pending}
            onClick={settle}
            data-testid="mark-paid"
            // The one write this panel wants pressed.
            className="ml-auto h-7 border-status-confirmed/40 bg-status-confirmed/12 px-2 text-xs font-medium text-status-confirmed hover:bg-status-confirmed/20"
          >
            <Check className="size-3.5" aria-hidden />
            Mark as paid
          </Button>
        </div>
      )}

      {open && (
        <div
          data-testid="balance-detail"
          className="grid gap-2 border-t border-border pt-2"
        >
          <BalanceLines heading="Paid for" lines={lines?.paid ?? []} currency={currency} />
          <BalanceLines heading="Share of" lines={lines?.owed ?? []} currency={currency} />
          {recorded.map((transfer) => (
            <RecordedLine
              key={transfer.id}
              tripId={tripId}
              transfer={transfer}
              currency={currency}
              canRemove={canRecord}
            />
          ))}
        </div>
      )}
    </li>
  );
}

function BalanceLines({
  heading,
  lines,
  currency,
}: {
  heading: string;
  lines: { expenseId: string; description: string; cents: number }[];
  currency: string;
}) {
  if (lines.length === 0) return null;

  return (
    <div className="grid gap-0.5">
      <p className="text-xs font-medium text-muted-foreground">{heading}</p>
      <ul className="grid gap-0.5">
        {lines.map((line, index) => (
          <li
            key={`${line.expenseId}-${index}`}
            className="flex items-baseline justify-between gap-2 text-xs"
          >
            <span className="min-w-0 truncate text-muted-foreground">
              {line.description}
            </span>
            <span className="tabular shrink-0">
              {formatCents(line.cents, currency)}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/**
 * A transfer this person has already made, inside their own row.
 *
 * It used to be a third list under the other two. Folding it into the person it
 * is about is what makes the panel one list — and the undo has to come with it,
 * because "mark as paid" is one click and a settlement that could not be taken
 * back would make that click the riskiest control on the page.
 */
function RecordedLine({
  tripId,
  transfer,
  currency,
  canRemove,
}: {
  tripId: string;
  transfer: RecordedSettlement;
  currency: string;
  canRemove: boolean;
}) {
  const [pending, startTransition] = useTransition();

  function remove() {
    if (pending) return;

    const formData = new FormData();
    formData.set("tripId", tripId);
    formData.set("settlementId", transfer.id);

    startTransition(async () => {
      const result = await deleteSettlement(idleState, formData);
      if (result.ok) {
        if (result.message) toast.success(result.message);
        return;
      }
      toast.error(result.error ?? GENERIC_ERROR);
    });
  }

  return (
    <div
      data-testid="recorded-row"
      className="flex items-center gap-1.5 rounded-md bg-muted/40 px-2 py-1 text-xs"
    >
      <Check className="size-3 shrink-0 text-status-confirmed" aria-hidden />
      <span className="min-w-0 truncate text-muted-foreground">
        {transfer.from_party === "fund" ? "From the pot" : "Paid the pot"}
        {transfer.settled_on ? ` · ${formatShortDate(transfer.settled_on)}` : ""}
      </span>
      <span className="tabular ml-auto shrink-0 font-medium">
        {formatCents(transfer.amount_cents, currency)}
      </span>
      {canRemove && (
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          disabled={pending}
          onClick={remove}
          aria-label="Undo this transfer"
          className="size-6 text-muted-foreground"
        >
          <Undo2 className="size-3" aria-hidden />
        </Button>
      )}
    </div>
  );
}
