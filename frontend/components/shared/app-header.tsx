import { Logo } from "@/components/shared/logo";
import { UserMenu } from "@/components/shared/user-menu";
import { displayNameOf } from "@/lib/auth/display";
import { getProfile, getUser } from "@/lib/auth/session";

/** Top bar shared by the dashboard and every trip view. */
export async function AppHeader() {
  const [profile, user] = await Promise.all([getProfile(), getUser()]);
  const email = profile?.email ?? user?.email ?? "";
  const name = displayNameOf(profile ?? (email ? { display_name: null, email } : null));

  return (
    <header className="sticky top-0 z-40 border-b border-border bg-background/85 backdrop-blur">
      <div className="mx-auto flex h-14 w-full max-w-5xl items-center justify-between gap-3 px-4">
        <Logo href="/dashboard" />
        {email && <UserMenu name={name} email={email} />}
      </div>
    </header>
  );
}
