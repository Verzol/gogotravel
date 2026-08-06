import { ledgerCsv } from "@/lib/budget/export";
import { getTripBudget } from "@/lib/data/expenses";
import { getTripContext } from "@/lib/data/trips";

/**
 * The ledger as a CSV download.
 *
 * A route handler rather than a server action, because the answer is a *file*:
 * an action returns a value into a React transition and has nowhere to put a
 * Content-Disposition. The link in components/budget/budget-export.tsx is a
 * plain anchor for the same reason — the browser already knows how to do this.
 *
 * Authorization is `getTripContext`, the same membership gate the page itself
 * uses: it throws notFound() for a non-member, so a stranger with a guessed
 * trip id gets a 404 here exactly as they would on the screen. There is no
 * separate check to keep in step, which is the point of routing it through the
 * same reader.
 *
 * Dynamic on purpose. This is somebody's money at the moment they asked for it,
 * and a cached copy of a ledger is a wrong ledger.
 */
export const dynamic = "force-dynamic";

function filenameFor(tripName: string): string {
  const slug =
    tripName
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .replace(/[^A-Za-z0-9]+/g, "-")
      .replace(/^-|-$/g, "")
      .toLowerCase() || "trip";
  return `${slug}-budget.csv`;
}

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ tripId: string }> },
) {
  const { tripId } = await params;
  const { trip, members } = await getTripContext(tripId);
  const budget = await getTripBudget(tripId, members);

  const csv = ledgerCsv({
    expenses: budget.expenses,
    balances: budget.balances,
    currency: trip.currency,
  });

  return new Response(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${filenameFor(trip.name)}"`,
      // Never stored anywhere on the way back, for the same reason as
      // force-dynamic above.
      "Cache-Control": "no-store",
    },
  });
}
