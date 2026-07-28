import Link from "next/link";

import { cn } from "@/lib/utils";

/**
 * Wordmark. The mark is a ticket stub — a rounded tile with two punch notches
 * bitten out of its right edge, which is where the day rail's ticket geometry
 * comes from.
 */
export function Logo({
  href = "/",
  className,
  showWordmark = true,
}: {
  href?: string | null;
  className?: string;
  showWordmark?: boolean;
}) {
  const content = (
    <span className={cn("inline-flex items-center gap-2", className)}>
      <span
        aria-hidden
        className="relative grid size-7 place-items-center rounded-md bg-primary font-mono text-[0.65rem] font-bold tracking-tight text-primary-foreground"
      >
        GG
        <span className="absolute -right-[3px] top-1.5 size-1.5 rounded-full bg-background" />
        <span className="absolute -right-[3px] bottom-1.5 size-1.5 rounded-full bg-background" />
      </span>
      {showWordmark && (
        <span className="font-display text-lg font-semibold tracking-tight">
          GoGoTravel
        </span>
      )}
    </span>
  );

  if (!href) return content;

  return (
    <Link href={href} className="rounded-md outline-offset-4">
      {content}
    </Link>
  );
}
