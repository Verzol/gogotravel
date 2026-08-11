"use client";

import Link, { useLinkStatus } from "next/link";
import { usePathname } from "next/navigation";
import { CalendarRange, House, Loader2, Map, Wallet, type LucideIcon } from "lucide-react";

import { cn } from "@/lib/utils";

/**
 * The four trip views.
 *
 * Bottom tab bar on phones, inline tabs on desktop. A view that does not exist
 * yet is marked "Soon" rather than hidden — the shape of the product should be
 * visible from the first screen. Only Map is left: Budget shipped in Phase 2 and
 * kept the badge for longer than it was true, which made the whole marker
 * untrustworthy.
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
  { key: "budget", label: "Budget", icon: Wallet, soon: false },
] as const;

/**
 * The tab's icon, or a spinner while that tab is the one being navigated to.
 *
 * **`useLinkStatus` only works from inside the `<Link>`**, which is why this is
 * a component and not a flag on the parent — the hook reads the status of the
 * nearest enclosing link, so there is nothing to subscribe to further up.
 *
 * The point is the gap it fills. Against a database ~250ms away the trip
 * segments take the better part of a second to answer, and until the first byte
 * arrives Next has nothing to paint: the old page stays on screen, unchanged,
 * and the tap reads as having missed. This appears on the *thing that was
 * pressed* within a frame, which is the acknowledgement the skeletons cannot
 * give — they only show up once the response has started.
 *
 * Swapping the glyph rather than adding one keeps the tab exactly its own width,
 * so the bar does not shuffle mid-navigation. Both are `size-4`/`size-5` from
 * the caller for the same reason.
 */
function TabIcon({ icon: Icon, className }: { icon: LucideIcon; className: string }) {
  const { pending } = useLinkStatus();

  if (!pending) return <Icon className={className} aria-hidden />;

  return (
    <>
      <Loader2 className={cn(className, "animate-spin")} aria-hidden />
      <span className="sr-only">Loading</span>
    </>
  );
}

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
                <TabIcon icon={Icon} className="size-4" />
                {label}
                {soon && (
                  <span className="rounded-full bg-muted px-1.5 py-0.5 text-[0.625rem] font-medium text-muted-foreground">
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
                <TabIcon icon={Icon} className="size-5" />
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
