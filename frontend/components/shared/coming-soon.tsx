import { EmptyState } from "@/components/shared/empty-state";

/**
 * Placeholder for a view whose schema does not exist yet.
 *
 * Phases 2–4 in docs/03-Architecture.md §8. This says plainly what is missing
 * and when it arrives, rather than rendering an empty page that reads as broken.
 */
export function ComingSoon({
  icon,
  title,
  description,
  phase,
}: {
  icon?: React.ComponentType<{ className?: string }>;
  title: string;
  description: string;
  phase: string;
}) {
  return (
    <EmptyState
      icon={icon}
      title={title}
      description={description}
      action={
        <span className="rounded-full border border-border bg-background px-2.5 py-1 font-mono text-[0.6875rem] uppercase tracking-[0.12em] text-muted-foreground">
          {phase}
        </span>
      }
    />
  );
}
