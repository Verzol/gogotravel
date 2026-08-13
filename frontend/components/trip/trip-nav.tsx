"use client";

import { useState, type MouseEvent } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { CalendarRange, House, Map, Wallet } from "lucide-react";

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

export function TripNav({ tripId }: { tripId: string }) {
  const pathname = usePathname();
  const root = `/trips/${tripId}`;

  // Longest match wins. A plain startsWith would make Overview ("" -> the root)
  // match every sub-route, so every tab would read as active at once.
  const current =
    TABS.filter((t) => (t.key ? pathname.startsWith(`${root}/${t.key}`) : pathname === root))
      .sort((a, b) => b.key.length - a.key.length)[0] ?? null;

  /**
   * The tab being navigated to, painted as active before its page answers.
   *
   * This replaces a spinner that swapped the pressed tab's glyph (via
   * `useLinkStatus`), and it solves the same problem: against a database a few
   * hundred milliseconds away Next has nothing to paint until the first byte
   * arrives, so the old page sits there unchanged and the tap reads as having
   * missed. Moving the underline is the cheaper acknowledgement — it says
   * *where you are going* rather than *something is happening*, and it costs no
   * animation and no change to the tab's width.
   *
   * It is optimistic and therefore has to be walked back, which is what the
   * `seen` pathname is for: any change of route — the navigation landing, the
   * back button, a link somewhere else on the page — drops the guess and hands
   * the underline back to `current`. This is React's adjust-state-during-render
   * idiom rather than an effect, because an effect that calls setState paints
   * the stale tab for a frame first. Deriving it instead (comparing the click's
   * pathname to the live one) cannot work: going Overview → Timeline → back
   * leaves those two comparisons identical to a click still in flight.
   *
   * Modified clicks are left alone because they open a new tab and this one is
   * not going anywhere.
   *
   * `aria-current` stays bound to the *real* pathname on purpose. It means
   * "this is the current page", and until the response commits it is not — a
   * screen reader announcing the destination early would be a lie where the
   * underline is a promise.
   */
  const [going, setGoing] = useState<string | null>(null);
  const [seen, setSeen] = useState(pathname);
  if (seen !== pathname) {
    setSeen(pathname);
    setGoing(null);
  }

  const shown = (seen === pathname ? going : null) ?? current?.key ?? null;

  function go(key: string) {
    return (event: MouseEvent<HTMLAnchorElement>) => {
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      setGoing(key);
    };
  }

  return (
    <>
      {/* Desktop: inline under the trip header. */}
      <nav
        aria-label="Trip views"
        className="hidden border-b border-border sm:block"
      >
        <div className="mx-auto flex w-full max-w-5xl gap-1 px-4">
          {TABS.map(({ key, label, icon: Icon, soon }) => {
            const active = shown === key;
            return (
              <Link
                key={key}
                href={key ? `${root}/${key}` : root}
                onClick={go(key)}
                aria-current={current?.key === key ? "page" : undefined}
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
            const active = shown === key;
            return (
              <Link
                key={key}
                href={key ? `${root}/${key}` : root}
                onClick={go(key)}
                aria-current={current?.key === key ? "page" : undefined}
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
