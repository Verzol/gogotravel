import { Logo } from "@/components/shared/logo";
import { Skeleton } from "@/components/ui/skeleton";

/**
 * The invite landing while the token is looked up.
 *
 * The logo is drawn for real rather than skeletoned. This is the first screen a
 * person who has never used the product sees, arriving from a link somebody
 * sent them — a page of grey boxes with no name on it reads as a broken link,
 * which is exactly the thing they are already half-expecting.
 *
 * Nothing below it commits to an outcome: `getInviteLanding` can answer with a
 * trip, an expired token or an unknown one, and three of those render nothing
 * like each other. So this is the shape they share — a heading, a line of
 * detail, one control.
 */
export default function JoinLoading() {
  return (
    <div
      className="grid min-h-svh place-items-center px-4 py-10"
      aria-busy
      aria-label="Loading the invitation"
    >
      <div className="grid w-full max-w-sm justify-items-center gap-5">
        <Logo href={null} />
        <Skeleton className="h-7 w-52 rounded" />
        <Skeleton className="h-4 w-40 rounded" />
        <Skeleton className="h-9 w-full rounded-md" />
      </div>
    </div>
  );
}
