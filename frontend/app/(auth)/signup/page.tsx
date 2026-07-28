import type { Metadata } from "next";

import { SignupForm } from "@/components/auth/signup-form";
import { safeRedirect } from "@/lib/forms";

export const metadata: Metadata = { title: "Create account" };

export default async function SignupPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string }>;
}) {
  const { next } = await searchParams;
  const destination = safeRedirect(next);
  const joining = destination.startsWith("/join/");

  return (
    <div className="grid gap-6">
      <div className="grid gap-1.5">
        <h1 className="font-display text-2xl font-semibold tracking-tight">
          Create your account
        </h1>
        <p className="text-sm text-muted-foreground">
          {joining
            ? "Create an account to join the trip you were invited to."
            : "One account, every trip you plan together."}
        </p>
      </div>
      <SignupForm next={destination} />
    </div>
  );
}
