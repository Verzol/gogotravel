import type { LucideIcon } from "lucide-react";

import { SectionLabel } from "@/components/shared/page-header";
import { cn } from "@/lib/utils";

/**
 * The three rail panels look identical and that was the whole problem.
 *
 * Settling up, the pot and the trip so far each hand-rolled the same
 * `grid gap-2.5 rounded-xl border border-border bg-card p-4` and topped it with
 * the same muted label, so telling them apart mid-scroll meant reading. An icon
 * does that job in a glance and costs no vertical space.
 *
 * **Only one panel gets a hue, and that is deliberate.** There are not three
 * spare colours: the category palette uses amber, sky, emerald, violet, rose and
 * teal, `--primary` is avocado and `--signal` is amber again. Giving each panel
 * its own would repeat a category hue — and `CategorySplit`'s legend lives
 * inside one of these panels, where a repeated colour stops being a key. So the
 * hero panel takes the primary and the other two are told apart by their icon.
 */
export const PANEL = "grid gap-2.5 rounded-xl border border-border bg-card p-4";

/** The one panel this tab is opened for gets a primary rule along its top. */
export const PANEL_HERO = "border-t-2 border-t-primary/70";

export function PanelHead({
  icon: Icon,
  hero,
  children,
  action,
}: {
  icon: LucideIcon;
  /** The trip total. One per screen — see the note above. */
  hero?: boolean;
  children: React.ReactNode;
  /** An export button, a pencil — whatever belongs on the heading's right. */
  action?: React.ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div className="flex min-w-0 items-center gap-2">
        <span
          aria-hidden
          className={cn(
            "grid size-6 shrink-0 place-items-center rounded-md",
            hero ? "bg-primary/12 text-primary" : "bg-muted text-muted-foreground",
          )}
        >
          <Icon className="size-3.5" />
        </span>
        <SectionLabel>{children}</SectionLabel>
      </div>
      {action}
    </div>
  );
}
