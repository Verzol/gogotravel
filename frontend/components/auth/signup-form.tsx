"use client";

import Link from "next/link";
import { useActionState } from "react";
import { MailCheck } from "lucide-react";

import { signUp } from "@/app/actions/auth";
import { Field, FormError } from "@/components/shared/field";
import { SubmitButton } from "@/components/shared/submit-button";
import { Input } from "@/components/ui/input";
import { idleState } from "@/lib/forms";

export function SignupForm({ next }: { next: string }) {
  const [state, formAction] = useActionState(signUp, idleState);

  // The account exists but needs its email confirmed before it has a session.
  if (state.ok && state.message === "confirm-email") {
    return (
      <div className="grid gap-3 rounded-lg border border-border bg-card p-5 text-center">
        <MailCheck className="mx-auto size-6 text-primary" aria-hidden />
        <div className="grid gap-1">
          <p className="font-display text-base font-semibold">
            Confirm your email
          </p>
          <p className="text-sm text-muted-foreground">
            We sent you a link. Open it to finish setting up your account, then
            come back and sign in.
          </p>
        </div>
        <Link
          href={`/login?next=${encodeURIComponent(next)}`}
          className="text-sm font-medium underline underline-offset-4"
        >
          Go to sign in
        </Link>
      </div>
    );
  }

  return (
    <form action={formAction} className="grid gap-4">
      <input type="hidden" name="next" value={next} />
      <FormError>{state.error}</FormError>

      <Field
        name="displayName"
        label="Name"
        hint="This is how the rest of the trip sees you."
        error={state.fieldErrors?.displayName}
        required
      >
        <Input
          id="displayName"
          name="displayName"
          autoComplete="name"
          placeholder="Alex Nguyen"
          required
        />
      </Field>

      <Field name="email" label="Email" error={state.fieldErrors?.email} required>
        <Input
          id="email"
          name="email"
          type="email"
          autoComplete="email"
          placeholder="you@example.com"
          required
        />
      </Field>

      <Field
        name="password"
        label="Password"
        hint="At least 6 characters."
        error={state.fieldErrors?.password}
        required
      >
        <Input
          id="password"
          name="password"
          type="password"
          autoComplete="new-password"
          minLength={6}
          required
        />
      </Field>

      <SubmitButton className="mt-1 w-full" pendingLabel="Creating account">
        Create account
      </SubmitButton>

      <p className="text-center text-sm text-muted-foreground">
        Already have an account?{" "}
        <Link
          href={`/login?next=${encodeURIComponent(next)}`}
          className="font-medium text-foreground underline underline-offset-4"
        >
          Sign in
        </Link>
      </p>
    </form>
  );
}
