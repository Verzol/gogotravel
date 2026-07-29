"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { CalendarRange, House, Map, Wallet } from "lucide-react";

import { cn } from "@/lib/utils";

/**
 * The four trip views.
 *
 * Bottom tab bar on phones, inline tabs on desktop. Map and Budget are marked
 * "Soon" rather than hidden — the shape of the product should be visible from
 * the first screen, even while two of its views are still schema-less.
 *
 * **Members is deliberately not here.** It used to be, and it was the tab most
 * people opened exactly twice: once to invite, once to see who was coming. The
 * glanceable half of it — faces and attendance — moved onto Overview, and the
 * managing half stayed at /trips/[tripId]/members, reachable from there. That
 * keeps this bar at four, which is what a 390px phone can hold without each
 * target dropping under a thumb's width.
 *
 * Overview's key is "" because it is the trip root, which is also why `current`
 * below cannot be a plain startsWith.
 */
const TABS = [
  { key: "", label: "Overview", icon: House, soon: false },
  { key: "timeline", label: "Timeline", icon: CalendarRange, soon: false },
  { key: "map", label: "Map", icon: Map, soon: true },
  { key: "budget", label: "Budget", icon: Wallet, soon: true },
] as const;

export function TripNav({ tripId }: { tripId: string }) {
  const pathname = usePathname();
  const root = `/trips/${tripId}`;

  // Longest match wins. A plain startsWith would make Overview ("" -> the root)
  // match every sub-route, so every tab would read as active at once.
  const current =
    TABS.filter((t) => (t.key ? pathname.startsWith(`${root}/${t.key}`) : pathname === root))
      .sort((a, b) => b.key.length - a.key.length)[0] ?? null;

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
                href={key ? `${root}/${key}` : root}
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
                href={key ? `${root}/${key}` : root}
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
