import { redirect } from "next/navigation";

import { Logo } from "@/components/shared/logo";
import { StatusBadge, StatusStub } from "@/components/shared/status-badge";
import { ButtonLink } from "@/components/ui/button";
import { getUser } from "@/lib/auth/session";
import type { ActivityStatus } from "@/lib/auth/roles";

/**
 * The hero is a real day off a real timeline, because that is the thing this
 * product actually is — not a feature grid describing it.
 */
const SAMPLE = [
  { time: "09:15", title: "Pastéis de Belém", tag: "Food", status: "confirmed" },
  { time: "10:30", title: "Jerónimos Monastery", tag: "Sightseeing", status: "confirmed" },
  { time: "15:00", title: "Tram 28 end to end", tag: "Transport", status: "maybe" },
] satisfies { time: string; title: string; tag: string; status: ActivityStatus }[];

export default async function HomePage() {
  if (await getUser()) redirect("/dashboard");

  return (
    <div className="flex min-h-svh flex-col">
      <header className="mx-auto flex h-14 w-full max-w-5xl items-center justify-between px-4">
        <Logo href={null} />
        <ButtonLink variant="ghost" size="sm" href="/login">
          Sign in
        </ButtonLink>
      </header>

      <main className="mx-auto grid w-full max-w-5xl flex-1 items-center gap-10 px-4 py-10 lg:grid-cols-2 lg:gap-16 lg:py-20">
        <div className="grid gap-5">
          <p className="font-mono text-[0.6875rem] uppercase tracking-[0.16em] text-muted-foreground">
            Group trips, minus the group chat
          </p>
          <h1 className="font-display text-4xl font-semibold leading-[1.05] tracking-tight sm:text-5xl">
            Everyone&rsquo;s plan,
            <br />
            on one timeline.
          </h1>
          <p className="max-w-md text-base leading-relaxed text-muted-foreground">
            Ideas, maybes and confirmed bookings live side by side, day by day.
            Invite the group with a link and watch the trip stop being your
            problem alone.
          </p>
          <div className="flex flex-wrap gap-3 pt-1">
            <ButtonLink href="/signup">Start a trip</ButtonLink>
            <ButtonLink variant="outline" href="/login">
              I already have an account
            </ButtonLink>
          </div>
        </div>

        {/* The day rail, in miniature. */}
        <div className="rounded-2xl border border-border bg-card p-4 shadow-sm sm:p-6">
          <div className="flex items-baseline gap-3 border-b border-border pb-2">
            <span className="tabular rounded bg-muted px-1.5 py-0.5 text-[0.6875rem] font-medium uppercase tracking-wider text-muted-foreground">
              Day 2
            </span>
            <span className="font-display text-base font-semibold">
              Sat 15 Aug
            </span>
          </div>

          <div className="mt-3 grid gap-2.5">
            {SAMPLE.map((item) => (
              <div key={item.title} className="flex items-stretch">
                <span className="tabular w-12 shrink-0 pt-2.5 text-right text-xs font-medium text-muted-foreground">
                  {item.time}
                </span>
                <span aria-hidden className="relative mx-3 w-px shrink-0 bg-border">
                  <span className="absolute left-1/2 top-3 size-1.5 -translate-x-1/2 rounded-full bg-border ring-2 ring-card" />
                </span>
                <article className="relative min-w-0 flex-1 rounded-lg border border-border bg-background py-2 pl-4 pr-3">
                  <StatusStub status={item.status} />
                  <h3 className="text-sm font-medium leading-snug">
                    {item.title}
                  </h3>
                  <div className="mt-1 flex flex-wrap items-center gap-1.5">
                    <StatusBadge status={item.status} />
                    <span className="rounded-full border border-border px-2 py-0.5 text-[0.6875rem] text-muted-foreground">
                      {item.tag}
                    </span>
                  </div>
                </article>
              </div>
            ))}

            <div className="ml-[3.8rem] rounded-lg border border-dashed border-border bg-muted/20 px-3 py-2.5">
              <p className="font-mono text-[0.6875rem] uppercase tracking-[0.12em] text-muted-foreground">
                No time set
              </p>
              <p className="mt-1 text-sm">Dinner in Cais do Sodré</p>
              <p className="mt-0.5 text-xs text-muted-foreground">
                Nobody has booked anything.
              </p>
            </div>
          </div>
        </div>
      </main>

      <footer className="mx-auto w-full max-w-5xl px-4 py-6 text-xs text-muted-foreground">
        Built for the person who always ends up organising it.
      </footer>
    </div>
  );
}
