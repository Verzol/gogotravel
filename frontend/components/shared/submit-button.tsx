"use client";

import { useFormStatus } from "react-dom";
import { Loader2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

type Props = React.ComponentProps<typeof Button> & {
  /** Shown while the action is in flight. Keep it the same verb as the label. */
  pendingLabel?: string;
  /**
   * For a form that submits by hand rather than through `<form action>`.
   * useFormStatus only knows about the latter, and a dialog that must survive
   * a refused submit cannot use it — React resets such a form on the way out.
   */
  pending?: boolean;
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
  pending: pendingProp,
  className,
  ...props
}: Props) {
  const { pending: formPending } = useFormStatus();
  const pending = formPending || pendingProp;

  return (
    <Button
      type="submit"
      className={cn("gap-2", className)}
      {...props}
      // After the spread on purpose. It used to sit before it, so a caller
      // that passed no `disabled` spread `undefined` straight over the top and
      // the pending state never actually disabled anything — the button looked
      // busy and stayed clickable.
      disabled={pending || props.disabled}
    >
      {pending && <Loader2 className="size-4 animate-spin" aria-hidden />}
      {pending && pendingLabel ? pendingLabel : children}
    </Button>
  );
}
