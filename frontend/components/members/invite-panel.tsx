"use client";

import { useActionState, useEffect, useState } from "react";
import { Check, Copy, Link2, Plus } from "lucide-react";
import { toast } from "sonner";

import { createInvite, revokeInvite } from "@/app/actions/invites";
import { Field, FormError } from "@/components/shared/field";
import { SelectInput } from "@/components/shared/select-input";
import { SubmitButton } from "@/components/shared/submit-button";
import { SectionLabel } from "@/components/shared/page-header";
import { Button } from "@/components/ui/button";
import { INVITABLE_ROLES, ROLE_LABELS } from "@/lib/auth/roles";
import type { InviteWithState } from "@/lib/data/types";
import { formatShortDate } from "@/lib/format";
import { idleState } from "@/lib/forms";

/**
 * Deliberately three choices, not a day picker. A link that outlives the trip
 * is the failure case worth preventing; the exact hour is nobody's decision.
 */
const EXPIRY_OPTIONS = [
  { label: "Never", value: "" },
  { label: "7 days", value: "7" },
  { label: "30 days", value: "30" },
];

const STATE_COPY: Record<InviteWithState["state"], string> = {
  live: "Active",
  revoked: "Revoked",
  expired: "Expired",
};

/** Organizer-only. Invite links carry a role and can be revoked (PRD F3). */
export function InvitePanel({
  tripId,
  invites,
}: {
  tripId: string;
  invites: InviteWithState[];
}) {
  const [state, formAction] = useActionState(createInvite, idleState);

  useEffect(() => {
    if (state.ok && state.message) toast.success(state.message);
  }, [state]);

  return (
    <section className="grid gap-4 rounded-xl border border-border bg-card p-4">
      <div className="grid gap-1">
        <SectionLabel>Invite links</SectionLabel>
        <p className="text-xs text-muted-foreground">
          Anyone with the link joins with the role you pick. Revoke a link and it
          stops working immediately.
        </p>
      </div>

      <form action={formAction} className="flex flex-wrap items-end gap-3">
        <input type="hidden" name="tripId" value={tripId} />
        <Field name="role" label="Role" className="w-36" required>
          <SelectInput id="role" name="role" defaultValue="editor">
            {INVITABLE_ROLES.map((r) => (
              <option key={r} value={r}>
                {ROLE_LABELS[r]}
              </option>
            ))}
          </SelectInput>
        </Field>
        <Field name="expiresInDays" label="Expires" className="w-36">
          {/* "Never" posts an empty string, which the action's schema accepts
              as "no expiry" — see createInviteSchema. */}
          <SelectInput id="expiresInDays" name="expiresInDays" defaultValue="">
            {EXPIRY_OPTIONS.map((option) => (
              <option key={option.label} value={option.value}>
                {option.label}
              </option>
            ))}
          </SelectInput>
        </Field>
        <SubmitButton size="sm" variant="outline" pendingLabel="Creating">
          <Plus className="size-4" aria-hidden />
          Create link
        </SubmitButton>
      </form>
      <FormError>{state.error}</FormError>

      {invites.length === 0 ? (
        <p className="rounded-lg border border-dashed border-border px-3 py-4 text-center text-xs text-muted-foreground">
          No invite links yet.
        </p>
      ) : (
        <ul className="grid gap-2">
          {invites.map((invite) => (
            <InviteRow key={invite.id} tripId={tripId} invite={invite} />
          ))}
        </ul>
      )}
    </section>
  );
}

function InviteRow({
  tripId,
  invite,
}: {
  tripId: string;
  invite: InviteWithState;
}) {
  const [copied, setCopied] = useState(false);
  const [state, formAction] = useActionState(revokeInvite, idleState);
  const isLive = invite.state === "live";

  useEffect(() => {
    if (state.ok && state.message) toast.success(state.message);
    if (state.error) toast.error(state.error);
  }, [state]);

  async function copy() {
    const url = `${window.location.origin}/join/${invite.token}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      toast.success("Invite link copied.");
      setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error("Couldn't copy. Select the link and copy it manually.");
    }
  }

  return (
    <li
      data-testid="invite-row"
      className="flex flex-wrap items-center gap-2 rounded-lg border border-border px-3 py-2"
    >
      <Link2 className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
      <span className="tabular min-w-0 flex-1 truncate text-xs text-muted-foreground">
        /join/{invite.token}
      </span>
      <span className="rounded-full border border-border px-2 py-0.5 text-[0.6875rem] text-muted-foreground">
        {ROLE_LABELS[invite.role as "editor" | "viewer"]}
      </span>
      <span
        className={
          isLive
            ? "text-[0.6875rem] font-medium text-status-confirmed"
            : "text-[0.6875rem] font-medium text-muted-foreground"
        }
      >
        {STATE_COPY[invite.state]}
      </span>

      {isLive && invite.expires_at && (
        // Only on a live link: once it has expired or been revoked the state
        // above already says everything, and a date next to "Expired" reads as
        // a second, contradictory status.
        <span
          data-testid="invite-expiry"
          className="text-[0.6875rem] text-muted-foreground"
        >
          {`Expires ${formatShortDate(invite.expires_at.slice(0, 10))}`}
        </span>
      )}

      {isLive && (
        <>
          <Button
            variant="ghost"
            size="icon-sm"
            onClick={copy}
            aria-label="Copy invite link"
          >
            {copied ? (
              <Check className="size-4" aria-hidden />
            ) : (
              <Copy className="size-4" aria-hidden />
            )}
          </Button>
          <form action={formAction}>
            <input type="hidden" name="tripId" value={tripId} />
            <input type="hidden" name="inviteId" value={invite.id} />
            <SubmitButton
              variant="ghost"
              size="sm"
              className="text-xs text-muted-foreground"
              pendingLabel="Revoking"
            >
              Revoke
            </SubmitButton>
          </form>
        </>
      )}
    </li>
  );
}
