"use client";

import { useFormStatus } from "react-dom";
import { Loader2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

type Props = React.ComponentProps<typeof Button> & {
  /** Shown while the action is in flight. Keep it the same verb as the label. */
  pendingLabel?: string;
};

/**
 * A submit button that reports its own pending state.
 *
 * Must live inside the <form> it submits — useFormStatus reads the nearest
 * enclosing form.
 */
export function SubmitButton({
  children,
  pendingLabel,
  className,
  ...props
}: Props) {
  const { pending } = useFormStatus();

  return (
    <Button
      type="submit"
      disabled={pending || props.disabled}
      className={cn("gap-2", className)}
      {...props}
    >
      {pending && <Loader2 className="size-4 animate-spin" aria-hidden />}
      {pending && pendingLabel ? pendingLabel : children}
    </Button>
  );
}
