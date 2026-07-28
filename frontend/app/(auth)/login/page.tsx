import type { Metadata } from "next";

import { LoginForm } from "@/components/auth/login-form";
import { safeRedirect } from "@/lib/forms";

export const metadata: Metadata = { title: "Sign in" };

export default async function LoginPage({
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
          Sign in
        </h1>
        <p className="text-sm text-muted-foreground">
          {joining
            ? "Sign in to join the trip you were invited to."
            : "Pick up where your trip left off."}
        </p>
      </div>
      <LoginForm next={destination} />
    </div>
  );
}
