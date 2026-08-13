"use client";

import { useState } from "react";
import { PiggyBank } from "lucide-react";

import {
  DepositField,
  DepositRoster,
  DepositSummary,
} from "@/components/budget/deposit-panel";
import { FundLedger, FundSummary } from "@/components/budget/fund-panel";
import { PANEL, PanelHead } from "@/components/budget/panel-head";
import type { FundContribution, MemberWithProfile } from "@/lib/data/types";
import type { FundState } from "@/lib/data/expenses";

/**
 * The pot: one panel for one pile of money.
 *
 * There used to be two cards. "Deposits" listed who had paid their share of a
 * per-head target; "The fund" showed what was in the pot and what was left. But
 * a deposit *is* a fund contribution with a goal attached — deposit-panel.tsx
 * has said so in its own docstring the whole time — and the two cards had
 * different visual languages, different headings and no stated relationship, so
 * a reader had to work out for themselves that they were about the same money.
 * The arithmetic was already unified; only the presentation was pretending
 * otherwise, which is exactly the "second kind of arithmetic" the money rules
 * warn against.
 *
 * So: one heading, one hero number, and the deposit target as a qualifying line
 * under it rather than a rival to it. The checklist and the contribution
 * history are both real but neither is a standing question, so they go behind
 * one disclosure — open by default while people are still chipping in, because
 * "who has not paid yet" is the whole reason a target was set.
 */
export function PotPanel({
  tripId,
  fund,
  contributions,
  members,
  depositPerHeadCents,
  currency,
  viewerId,
  isOrganizer,
  daysLeft,
  closed,
}: {
  tripId: string;
  fund: FundState;
  contributions: FundContribution[];
  members: MemberWithProfile[];
  depositPerHeadCents: number | null;
  currency: string;
  viewerId: string;
  isOrganizer: boolean;
  /** Server-computed burn rate — see FundSummary for why it is not derived here. */
  daysLeft: number | null;
  /** The book is closed: the history stays, the two forms go. */
  closed: boolean;
}) {
  const [editingDeposit, setEditingDeposit] = useState(false);
  const [open, setOpen] = useState(true);

  const hasTarget = depositPerHeadCents !== null;

  return (
    <section
      data-testid="pot-panel"
      className={PANEL}
    >
      {/* One heading component across all three rail panels — the chrome, the
          label style and the icon chip all live in panel-head.tsx. */}
      <PanelHead icon={PiggyBank}>The pot</PanelHead>

      <FundSummary fund={fund} currency={currency} daysLeft={daysLeft} />

      {hasTarget && (
        <DepositSummary
          depositPerHeadCents={depositPerHeadCents}
          members={members}
          contributions={contributions}
          currency={currency}
        />
      )}

      <details
        className="group"
        data-testid="pot-details"
        open={open}
        onToggle={(event) => setOpen(event.currentTarget.open)}
      >
        <summary className="cursor-pointer text-xs text-muted-foreground marker:content-[''] hover:text-foreground">
          {/* Four alternative strings for one triangle, now three. The one that
              went was `pluralize(contributions.length, "top-up")` — a count
              used as the label for a disclosure, on a panel whose hero number
              is already the sum of exactly those top-ups. The other two are
              not interchangeable with it: "Add to the pot" is an invitation,
              and with the book closed there is no box behind this to accept
              it, so that invitation would be a dead end. */}
          {hasTarget || contributions.length > 0
            ? "Who has chipped in"
            : closed
              ? "Nothing in the pot"
              : "Add to the pot"}
          <span
            aria-hidden
            className="ml-1.5 inline-block transition-transform group-open:rotate-90"
          >
            &rsaquo;
          </span>
        </summary>

        <div className="grid gap-3 pt-3">
          {hasTarget && (
            <DepositRoster
              depositPerHeadCents={depositPerHeadCents}
              members={members}
              contributions={contributions}
              currency={currency}
              viewerId={viewerId}
            />
          )}

          <FundLedger
            tripId={tripId}
            contributions={contributions}
            members={members}
            currency={currency}
            viewerId={viewerId}
            isOrganizer={isOrganizer}
            closed={closed}
          />

          {isOrganizer && !closed && (
            <DepositField
              tripId={tripId}
              depositPerHeadCents={depositPerHeadCents}
              // The same rule the roster uses: anyone who said they are not
              // coming is not asked, and undecided still counts, because not
              // having answered is not the same as being out.
              askedCount={
                members.filter((member) => member.attendance !== "no").length
              }
              currency={currency}
              open={editingDeposit}
              onOpen={setEditingDeposit}
            />
          )}
        </div>
      </details>
    </section>
  );
}
