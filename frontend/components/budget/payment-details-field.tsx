"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";

import { savePaymentDetails } from "@/app/actions/profile";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { SelectInput } from "@/components/shared/select-input";
import { SubmitButton } from "@/components/shared/submit-button";
import { VIETNAM_BANKS, bankName } from "@/lib/budget/vietqr";
import { idleState } from "@/lib/forms";

/**
 * Where you want your money sent back to.
 *
 * **PARKED 2026-08-13 — nothing renders this.** The owner set the bank surface
 * aside for later, so this component and the QR it fed came off the settling-up
 * panel together. Nothing was deleted below it: `savePaymentDetails`, the
 * `payment_details` table and its RLS policy, `lib/budget/vietqr.ts` and
 * `lib/budget/qr.ts` are all intact and no row was touched. Reviving it is
 * rendering this again plus the QR block in balance-panel.tsx, and putting the
 * Suspense boundary back in the budget page — see the comment there, because
 * the boundary existed for `listPaymentDetails` and nothing else.
 *
 * Why it went as a pair with the QR: a "Pay by QR" toggle with no way left to
 * store an account is a control that can never light up. The two "Getting money
 * back" rows in docs/GoGoTravel-Scope.csv say what is on hold and what the
 * owner wants next (a link straight to a fund or a wallet).
 *
 * Deliberately small and deliberately last on the panel. Nobody has to fill it
 * in — the budget works untouched, and the only thing an empty one costs is the
 * QR on the rows where somebody owes you. Asking for an account number before
 * it is useful is how a trip planner starts feeling like a bank.
 *
 * What it is *not*: a payment integration. The number is stored so a QR can be
 * drawn from it on the server (lib/budget/qr.ts) and shown to the person paying
 * you. No money moves through this product and none of it reaches a third
 * party — see the note at the top of lib/budget/vietqr.ts about the hosted
 * image service that was not used.
 *
 * Who can read it is the RLS policy on payment_details: you, and people you
 * share a trip with. Not every account in the product, which is what putting
 * these columns on `users` would have meant.
 */
export function PaymentDetailsField({
  tripId,
  bankCode,
  accountNumber,
  accountHolder,
}: {
  tripId: string;
  bankCode: string | null;
  accountNumber: string | null;
  accountHolder: string | null;
}) {
  const [open, setOpen] = useState(false);
  const [bank, setBank] = useState(bankCode ?? "");
  const [account, setAccount] = useState(accountNumber ?? "");
  const [holder, setHolder] = useState(accountHolder ?? "");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;

    const formData = new FormData();
    formData.set("tripId", tripId);
    formData.set("bankCode", bank);
    formData.set("accountNumber", account);
    formData.set("accountHolder", holder);

    startTransition(async () => {
      const result = await savePaymentDetails(idleState, formData);
      if (result.ok) {
        setError(null);
        setOpen(false);
        if (result.message) toast.success(result.message);
        return;
      }
      setError(
        result.fieldErrors?.bankCode ??
          result.fieldErrors?.accountNumber ??
          result.error ??
          null,
      );
    });
  }

  if (!open) {
    return (
      <Button
        type="button"
        variant="ghost"
        size="sm"
        onClick={() => setOpen(true)}
        data-testid="payment-details-toggle"
        className="justify-self-start text-xs text-muted-foreground"
      >
        {accountNumber
          ? `Paid back to ${bankName(bankCode ?? "")} · ${accountNumber}`
          : "Where people pay you"}
      </Button>
    );
  }

  return (
    <form onSubmit={submit} className="grid gap-2 border-t border-border pt-3">
      <div className="grid gap-1">
        <label htmlFor="bankCode" className="text-xs font-medium text-muted-foreground">
          Bank
        </label>
        <SelectInput
          id="bankCode"
          name="bankCode"
          value={bank}
          disabled={pending}
          onValueChange={setBank}
          options={[
            { value: "", label: "Not set" },
            ...VIETNAM_BANKS.map((option) => ({
              value: option.bin,
              label: option.name,
            })),
          ]}
        />
      </div>

      <div className="grid gap-1">
        <label
          htmlFor="accountNumber"
          className="text-xs font-medium text-muted-foreground"
        >
          Account number
        </label>
        <Input
          id="accountNumber"
          value={account}
          disabled={pending}
          onChange={(event) => setAccount(event.target.value)}
          aria-invalid={error ? true : undefined}
          inputMode="numeric"
          className="h-9"
        />
      </div>

      <div className="grid gap-1">
        <label
          htmlFor="accountHolder"
          className="text-xs font-medium text-muted-foreground"
        >
          Name on the account
        </label>
        <Input
          id="accountHolder"
          value={holder}
          disabled={pending}
          onChange={(event) => setHolder(event.target.value)}
          placeholder="Optional"
          className="h-9"
        />
      </div>

      <div className="flex items-center gap-2">
        <SubmitButton pending={pending} className="h-9">
          Save
        </SubmitButton>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          disabled={pending}
          onClick={() => setOpen(false)}
          className="h-9 text-muted-foreground"
        >
          Cancel
        </Button>
      </div>

      {error ? (
        <p role="alert" className="text-xs text-destructive">
          {error}
        </p>
      ) : (
        // The privacy claim survives the trim on purpose: it is the reason
        // `payment_details` is a separate table with its own RLS rather than a
        // column on `users`, whose SELECT policy is `USING (true)`. What went
        // was "Clear both fields to remove it", which is discoverable by doing
        // it.
        <p className="text-xs text-muted-foreground">
          Only people on this trip can see it.
        </p>
      )}
    </form>
  );
}
