"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { CalendarRange, Map, Users, Wallet } from "lucide-react";

import { cn } from "@/lib/utils";

/**
 * The four trip views.
 *
 * Bottom tab bar on phones, inline tabs on desktop. Map and Budget are marked
 * "Soon" rather than hidden — the shape of the product should be visible from
 * the first screen, even while two of its views are still schema-less.
 */
const TABS = [
  { key: "timeline", label: "Timeline", icon: CalendarRange, soon: false },
  { key: "map", label: "Map", icon: Map, soon: true },
  { key: "budget", label: "Budget", icon: Wallet, soon: true },
  { key: "members", label: "Members", icon: Users, soon: false },
] as const;

export function TripNav({ tripId }: { tripId: string }) {
  const pathname = usePathname();
  const current = TABS.find((t) => pathname.startsWith(`/trips/${tripId}/${t.key}`));

  return (
    <>
      {/* Desktop: inline under the trip header. */}
      <nav
        aria-label="Trip views"
        className="hidden border-b border-border sm:block"
      >
        <div className="mx-auto flex w-full max-w-5xl gap-1 px-4">
          {TABS.map(({ key, label, icon: Icon, soon }) => {
            const active = current?.key === key;
            return (
              <Link
                key={key}
                href={`/trips/${tripId}/${key}`}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "-mb-px flex items-center gap-2 border-b-2 px-3 py-2.5 text-sm font-medium transition-colors",
                  active
                    ? "border-primary text-foreground"
                    : "border-transparent text-muted-foreground hover:text-foreground",
                )}
              >
                <Icon className="size-4" aria-hidden />
                {label}
                {soon && (
                  <span className="rounded-full bg-muted px-1.5 py-0.5 font-mono text-[0.625rem] uppercase tracking-wider text-muted-foreground">
                    Soon
                  </span>
                )}
              </Link>
            );
          })}
        </div>
      </nav>

      {/* Mobile: fixed bottom bar, thumb-reachable. */}
      <nav
        aria-label="Trip views"
        className="fixed inset-x-0 bottom-0 z-40 border-t border-border bg-background/95 backdrop-blur sm:hidden"
      >
        <div className="grid grid-cols-4">
          {TABS.map(({ key, label, icon: Icon, soon }) => {
            const active = current?.key === key;
            return (
              <Link
                key={key}
                href={`/trips/${tripId}/${key}`}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "flex flex-col items-center gap-1 py-2.5 text-[0.6875rem] font-medium transition-colors",
                  active ? "text-primary" : "text-muted-foreground",
                  soon && !active && "opacity-60",
                )}
              >
                <Icon className="size-5" aria-hidden />
                {label}
              </Link>
            );
          })}
        </div>
        {/* Keep the bar clear of the home indicator on iOS. */}
        <div className="h-[env(safe-area-inset-bottom)]" />
      </nav>
    </>
  );
}
