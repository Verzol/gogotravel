"use client";

import { useState, useTransition } from "react";
import { ArrowRight, Check, ChevronDown, QrCode, Trash2 } from "lucide-react";
import { toast } from "sonner";

import { deleteSettlement, recordSettlement } from "@/app/actions/settlements";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { displayNameOf, initialsOf } from "@/lib/auth/display";
import type { BalanceBreakdown } from "@/lib/data/expenses";
import type { MemberBalance, RecordedSettlement } from "@/lib/data/types";
import { FUND_ID, type Settlement } from "@/lib/settlement";
import { formatCents, formatShortDate, pluralize } from "@/lib/format";
import { idleState } from "@/lib/forms";
import { GENERIC_ERROR } from "@/lib/forms";
import { cn } from "@/lib/utils";

/**
 * Where everyone stands, the shortest way to fix it, and what has been fixed.
 *
 * Three lists, because they answer three different questions. The balances say
 * who is up and who is down; the suggested transfers say what to actually do
 * about it, in the fewest moves (docs/03-Architecture.md §6.3); the recorded
 * ones say what has already happened.
 *
 * **Paid and owed are both printed, not just the net.** Debt simplification
 * breaks the causal story — it will tell you to pay somebody you never borrowed
 * from, because it is optimising the number of transfers rather than preserving
 * who lent what. There is no algorithm that fixes that; the fix is to show the
 * two numbers a person can check against their own memory ("that is what I put
 * on my card", "that is my share of everything"), so the net becomes something
 * they derived rather than something they were told. Opening a row goes one
 * step further and names the expenses behind those two numbers, which is the
 * question that follows every disputed balance.
 *
 * Which is why the transfers are labelled as *derived* rather than phrased as
 * debts. "You owe Bob" invites the argument; "the shortest way to square up"
 * describes what the list is.
 *
 * **Marking one as paid is not a state on the suggestion.** It writes a
 * settlement row, which lands in the balance map as an ordinary pair of entries
 * and makes the suggestion disappear on the next read, because the balances it
 * came from have moved. Nothing here or in lib/settlement.ts knows what "paid
 * off" means — same trick the fund uses to make refunds fall out for free.
 */

/** A suggested transfer, with the bits only the server could work out. */
export type TransferView = Settlement & {
  /**
   * The payee's bank QR, already drawn, or null when they have not filled in
   * an account or the trip is not in a currency VietQR speaks.
   */
  qr: { svg: string; bank: string; account: string; holder: string | null } | null;
};

export function BalancePanel({
  tripId,
  balances,
  settlements,
  recorded,
  breakdown,
  currency,
  viewerId,
  isOrganizer,
  closed,
}: {
  tripId: string;
  balances: MemberBalance[];
  settlements: TransferView[];
  recorded: RecordedSettlement[];
  breakdown: Record<string, BalanceBreakdown>;
  currency: string;
  /** Marked in the list, so a person finds their own row without reading names. */
  viewerId?: string;
  isOrganizer: boolean;
  /**
   * The book has been closed, so nothing here writes any more.
   *
   * Folded into the two permission flags rather than checked separately: the
   * question a control asks itself is "may I be pressed", and a closed book is
   * one more reason the answer is no. Everything stays readable.
   */
  closed: boolean;
}) {
  const [open, setOpen] = useState<string | null>(null);

  // The fund settles like anybody else, so it turns up in these lists by id and
  // has to be nameable — otherwise the one transfer that matters most at the
  // end of a trip reads as "Someone pays Someone". It is deliberately absent
  // from the balances list: the fund's standing has its own panel, where "what
  // is left in the pot" is the question being answered.
  const nameById = new Map<string, string>([
    [FUND_ID, "The fund"],
    ...balances.map((b) => [b.userId, displayNameOf(b.user)] as [string, string]),
  ]);

  return (
    <div className="grid gap-4">
      <ul className="grid gap-1.5" data-testid="balance-list">
        {balances.map((balance) => {
          const name = displayNameOf(balance.user);
          const isViewer = balance.userId === viewerId;
          const lines = breakdown[balance.userId];
          const expandable =
            (lines?.paid.length ?? 0) > 0 || (lines?.owed.length ?? 0) > 0;
          const isOpen = open === balance.userId;

          return (
            <li
              key={balance.userId}
              data-testid="balance-row"
              className={cn(
                "grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-2 gap-y-0.5 rounded-lg border bg-card px-2.5 py-2",
                isViewer ? "border-primary/40" : "border-border",
              )}
            >
              <Avatar className="size-6 shrink-0 row-span-2">
                <AvatarFallback className="bg-secondary text-[0.5625rem] font-medium text-secondary-foreground">
                  {initialsOf(name)}
                </AvatarFallback>
              </Avatar>

              <span className="min-w-0 truncate text-sm font-medium">
                {isViewer ? "You" : name}
              </span>

              {/* A fill rather than coloured text alone. Red-on-white at 14px
                  is a colour you have to look for; a tinted pill is one you
                  land on — and this figure is the reason the panel exists. */}
              <span
                className={
                  balance.net > 0
                    ? "tabular rounded-md bg-status-confirmed/12 px-1.5 py-0.5 text-sm font-semibold text-status-confirmed"
                    : balance.net < 0
                      ? "tabular rounded-md bg-destructive/12 px-1.5 py-0.5 text-sm font-semibold text-destructive"
                      : "tabular rounded-md bg-muted px-1.5 py-0.5 text-sm font-medium text-muted-foreground"
                }
              >
                {/* Signed, and from the person's own point of view: "+12.00"
                    is money coming back to you. An unsigned number here would
                    need a legend to read. */}
                {balance.net > 0 ? "+" : ""}
                {formatCents(balance.net, currency)}
              </span>

              {/* The numbers the net is made of, so it can be checked by hand
                  rather than believed. `settled` only appears once somebody has
                  actually transferred something — on most trips it is zero and
                  a permanent "settled 0.00" would be three words of noise. */}
              {expandable ? (
                <button
                  type="button"
                  onClick={() => setOpen(isOpen ? null : balance.userId)}
                  aria-expanded={isOpen}
                  data-testid="balance-detail-toggle"
                  className="tabular col-span-2 flex cursor-pointer items-center gap-1 text-left text-xs text-muted-foreground hover:text-foreground"
                >
                  <span>
                    paid {formatCents(balance.paid, currency)} · owed{" "}
                    {formatCents(balance.owed, currency)}
                    {balance.settled !== 0 && (
                      <> · settled {formatCents(balance.settled, currency)}</>
                    )}
                  </span>
                  <ChevronDown
                    aria-hidden
                    className={cn("size-3 transition-transform", isOpen && "rotate-180")}
                  />
                </button>
              ) : (
                <span className="tabular col-span-2 text-xs text-muted-foreground">
                  paid {formatCents(balance.paid, currency)} · owed{" "}
                  {formatCents(balance.owed, currency)}
                </span>
              )}

              {isOpen && lines && (
                <div
                  data-testid="balance-detail"
                  className="col-span-3 grid gap-2 border-t border-border pt-2"
                >
                  <BalanceLines
                    heading="Paid for"
                    lines={lines.paid}
                    currency={currency}
                  />
                  <BalanceLines
                    heading="Share of"
                    lines={lines.owed}
                    currency={currency}
                  />
                </div>
              )}
            </li>
          );
        })}
      </ul>

      {settlements.length > 0 && (
        <div className="grid gap-1.5">
          <p className="text-xs text-muted-foreground">
            The shortest way to square up —{" "}
            {pluralize(settlements.length, "transfer")}.
          </p>
          <ul className="grid gap-1.5" data-testid="settlement-list">
            {settlements.map((settlement, index) => (
              <TransferRow
                key={`${settlement.from}-${settlement.to}-${index}`}
                tripId={tripId}
                transfer={settlement}
                fromName={nameById.get(settlement.from)}
                toName={nameById.get(settlement.to)}
                currency={currency}
                // Either end of a transfer may say it happened, because both of
                // them were there. A transfer involving the fund is the
                // organizer's, because the fund cannot speak for itself.
                canRecord={
                  !closed &&
                  (isOrganizer ||
                    settlement.from === viewerId ||
                    settlement.to === viewerId)
                }
              />
            ))}
          </ul>
        </div>
      )}

      {recorded.length > 0 && (
        <div className="grid gap-1.5">
          <p className="text-xs text-muted-foreground">
            Already paid — {pluralize(recorded.length, "transfer")}, and counted
            in the balances above.
          </p>
          <ul className="grid gap-1.5" data-testid="recorded-list">
            {recorded.map((transfer) => (
              <RecordedRow
                key={transfer.id}
                tripId={tripId}
                transfer={transfer}
                currency={currency}
                canRemove={!closed && (isOrganizer || transfer.created_by === viewerId)}
              />
            ))}
          </ul>
        </div>
      )}
    </div>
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
      <p className="text-xs font-medium text-muted-foreground">
        {heading}
      </p>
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
 * One suggested transfer, with the two things that end it: a QR to scan and a
 * button to say it is done.
 */
function TransferRow({
  tripId,
  transfer,
  fromName,
  toName,
  currency,
  canRecord,
}: {
  tripId: string;
  transfer: TransferView;
  fromName: string | undefined;
  toName: string | undefined;
  currency: string;
  canRecord: boolean;
}) {
  const [showQr, setShowQr] = useState(false);
  const [pending, startTransition] = useTransition();

  function markPaid() {
    if (pending) return;

    const formData = new FormData();
    formData.set("tripId", tripId);
    formData.set("from", transfer.from);
    formData.set("to", transfer.to);
    // The exact suggested amount, not a typed one. A partial payment is a
    // different gesture and would need its own field; the common case is
    // "I sent them what the list said" and asking for it again is a way to
    // get it wrong.
    formData.set("amount", String(transfer.amountCents / 100));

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
      data-testid="settlement-row"
      className="grid gap-1.5 rounded-lg border border-dashed border-border px-2.5 py-2 text-sm"
    >
      <div className="flex flex-wrap items-center gap-1.5">
        <Party name={fromName} id={transfer.from} />
        <ArrowRight className="size-3.5 text-muted-foreground" aria-hidden />
        <Party name={toName} id={transfer.to} />
        <span className="tabular ml-auto font-medium">
          {formatCents(transfer.amountCents, currency)}
        </span>
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        {transfer.qr && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => setShowQr((current) => !current)}
            aria-expanded={showQr}
            data-testid="transfer-qr-toggle"
            className="h-7 px-2 text-xs text-muted-foreground"
          >
            <QrCode className="size-3.5" aria-hidden />
            {showQr ? "Hide QR" : "Pay by QR"}
          </Button>
        )}
        {canRecord && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={pending}
            onClick={markPaid}
            data-testid="mark-paid"
            className="ml-auto h-7 px-2 text-xs"
          >
            <Check className="size-3.5" aria-hidden />
            Mark as paid
          </Button>
        )}
      </div>

      {showQr && transfer.qr && (
        <div
          data-testid="transfer-qr"
          className="grid justify-items-center gap-1 rounded-lg bg-muted/40 p-3"
        >
          {/* The encoder's own SVG, with its black swapped for currentColor in
              lib/budget/qr.ts so it reads in both themes. */}
          <div
            className="size-40 text-foreground [&>svg]:size-full"
            dangerouslySetInnerHTML={{ __html: transfer.qr.svg }}
          />
          <p className="tabular text-center text-[0.6875rem] text-muted-foreground">
            {transfer.qr.bank} · {transfer.qr.account}
            {transfer.qr.holder ? ` · ${transfer.qr.holder}` : ""}
          </p>
        </div>
      )}
    </li>
  );
}

/** One transfer somebody has already made. */
function RecordedRow({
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

  const from =
    transfer.from_party === "fund" ? "The fund" : displayNameOf(transfer.fromUser);
  const to = transfer.to_party === "fund" ? "The fund" : displayNameOf(transfer.toUser);

  return (
    <li
      data-testid="recorded-row"
      className="flex flex-wrap items-center gap-1.5 rounded-lg bg-muted/40 px-2.5 py-1.5 text-sm"
    >
      <Check className="size-3.5 shrink-0 text-status-confirmed" aria-hidden />
      <span className="min-w-0 truncate">
        {from} <span className="text-muted-foreground">paid</span> {to}
      </span>
      <span className="tabular ml-auto font-medium">
        {formatCents(transfer.amount_cents, currency)}
      </span>
      {transfer.settled_on && (
        <span className="text-[0.6875rem] text-muted-foreground">
          {formatShortDate(transfer.settled_on)}
        </span>
      )}
      {canRemove && (
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          disabled={pending}
          onClick={remove}
          aria-label="Remove this transfer"
          className="text-muted-foreground"
        >
          <Trash2 className="size-3.5" aria-hidden />
        </Button>
      )}
    </li>
  );
}

/**
 * One end of a transfer.
 *
 * The fund is styled apart from the people on purpose. It sits in the balance
 * map under an id exactly like a member's, so without this it reads as a person
 * nobody recognises — and "why do I owe The fund 40.00?" is the same confusion
 * as being told to pay a stranger, arriving by the same route.
 */
function Party({ name, id }: { name: string | undefined; id: string }) {
  if (id === FUND_ID) {
    return (
      <span className="rounded-full bg-muted px-2 py-0.5 text-xs font-medium text-muted-foreground">
        {name ?? "The fund"}
      </span>
    );
  }
  return <span className="font-medium">{name ?? "Someone"}</span>;
}
