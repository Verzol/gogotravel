import { cn } from "@/lib/utils";

/**
 * An empty screen is an invitation to act, not an apology.
 *
 * `title` names what isn't here yet; `action` is how to change that. If there
 * is no action the person can take, say why in `description` instead.
 */
export function EmptyState({
  icon: Icon,
  title,
  description,
  action,
  className,
}: {
  icon?: React.ComponentType<{ className?: string }>;
  title: string;
  description?: string;
  action?: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "grid place-items-center gap-3 rounded-xl border border-dashed border-border bg-muted/30 px-6 py-12 text-center",
        className,
      )}
    >
      {Icon && (
        <Icon className="size-6 text-muted-foreground" aria-hidden />
      )}
      <div className="grid gap-1">
        <p className="font-display text-base font-semibold">{title}</p>
        {description && (
          <p className="mx-auto max-w-sm text-sm text-muted-foreground">
            {description}
          </p>
        )}
      </div>
      {action}
    </div>
  );
}
