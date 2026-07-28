"use client";

import { useActionState } from "react";

import { acceptInvite } from "@/app/actions/invites";
import { FormError } from "@/components/shared/field";
import { SubmitButton } from "@/components/shared/submit-button";
import { idleState } from "@/lib/forms";

export function AcceptInviteForm({
  token,
  tripName,
}: {
  token: string;
  tripName: string;
}) {
  const [state, formAction] = useActionState(acceptInvite, idleState);

  return (
    <form action={formAction} className="grid gap-3">
      <input type="hidden" name="token" value={token} />
      <FormError>{state.error}</FormError>
      <SubmitButton className="w-full" pendingLabel="Joining">
        Join {tripName}
      </SubmitButton>
    </form>
  );
}
