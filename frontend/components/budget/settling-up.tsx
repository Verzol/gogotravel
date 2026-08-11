import { BalancePanel, type TransferView } from "@/components/budget/balance-panel";
import { PaymentDetailsField } from "@/components/budget/payment-details-field";
import { Skeleton } from "@/components/ui/skeleton";
import { renderQrSvg } from "@/lib/budget/qr";
import { bankName, vietQrPayload } from "@/lib/budget/vietqr";
import type { BalanceBreakdown } from "@/lib/data/expenses";
import { listPaymentDetails } from "@/lib/data/expenses";
import type { MemberBalance, RecordedSettlement } from "@/lib/data/types";
import { FUND_ID, type Settlement } from "@/lib/settlement";

/**
 * The inside of the settling-up panel, split out so it can stream.
 *
 * **This exists for one reason: it is the last round trip on the page.** The
 * board, the spend meter and the pot are all rendered from `getTripBudget`,
 * which has already resolved by the time the page function reaches this — but
 * `listPaymentDetails` cannot start until the settlement list exists, because
 * it asks for the payees' accounts. Awaiting it in the page body made the whole
 * screen wait on a query that only three lines of it need, and against a
 * database roughly 250ms away that is a quarter of a second where nothing at
 * all is on screen.
 *
 * Behind a `Suspense`, the same query costs nothing on the critical path: the
 * ledger and both other panels flush while this is still in flight, and the
 * balances drop into a box that was already the right size.
 *
 * The panel's heading, its export button and the close-the-book control stay in
 * the page. They need nothing from here, and a heading that arrives late reads
 * as a panel appearing out of nowhere.
 *
 * Written as an async server component rather than a promise passed down and
 * `use()`d: the QR is drawn here (see below), and nothing about that should go
 * anywhere near a client bundle.
 */
export async function SettlingUp({
  tripId,
  tripName,
  balances,
  settlements,
  recorded,
  breakdown,
  currency,
  viewerId,
  isOrganizer,
  closed,
}: {
  tripId: string;
  /** Rides along on the QR as the transfer note, so a bank app shows it. */
  tripName: string;
  balances: MemberBalance[];
  settlements: Settlement[];
  recorded: RecordedSettlement[];
  breakdown: Record<string, BalanceBreakdown>;
  currency: string;
  viewerId: string;
  isOrganizer: boolean;
  closed: boolean;
}) {
  /**
   * The bank QR for each suggested transfer, drawn here rather than in the
   * browser.
   *
   * Two reasons, both in lib/budget/qr.ts: the encoder is dead weight in a
   * client bundle, and the account number behind the picture has no business
   * being shipped to every member's browser when only the pixels are needed.
   *
   * Only where it can mean something — the payee has filled in an account, and
   * the trip is in VND, which is the one currency VietQR speaks. Anything else
   * gets no QR rather than a code no banking app will accept.
   */
  const payees = settlements.map((transfer) => transfer.to).filter((id) => id !== FUND_ID);
  // The viewer's own id rides along so the "where people pay you" control at
  // the bottom of the panel can show what is already stored, without a second
  // round trip for one row.
  const details = await listPaymentDetails([...new Set([...payees, viewerId])]);

  const views: TransferView[] = await Promise.all(
    settlements.map(async (transfer) => {
      const account = transfer.to === FUND_ID ? undefined : details.get(transfer.to);
      if (!account || currency !== "VND") return { ...transfer, qr: null };

      const payload = vietQrPayload({
        bankBin: account.bank_code,
        accountNumber: account.account_number,
        amountCents: transfer.amountCents,
        note: tripName,
      });
      const svg = payload ? await renderQrSvg(payload) : null;

      return {
        ...transfer,
        qr: svg
          ? {
              svg,
              bank: bankName(account.bank_code),
              account: account.account_number,
              holder: account.account_holder,
            }
          : null,
      };
    }),
  );

  const myDetails = details.get(viewerId);

  return (
    <>
      <BalancePanel
        tripId={tripId}
        balances={balances}
        settlements={views}
        recorded={recorded}
        breakdown={breakdown}
        currency={currency}
        viewerId={viewerId}
        isOrganizer={isOrganizer}
        closed={closed}
      />
      {settlements.length === 0 && (
        <p className="text-xs text-muted-foreground">
          Everyone is square — nothing to transfer.
        </p>
      )}
      <PaymentDetailsField
        tripId={tripId}
        bankCode={myDetails?.bank_code ?? null}
        accountNumber={myDetails?.account_number ?? null}
        accountHolder={myDetails?.account_holder ?? null}
      />
    </>
  );
}

/**
 * What sits in the panel until the accounts arrive.
 *
 * Sized off the balance list, which is the tall part and whose length is known
 * before this renders — so the fallback takes the height the real panel will
 * take and the two panels below it do not jump when it resolves. That is the
 * whole reason `rows` is a prop rather than a fixed three.
 */
export function SettlingUpSkeleton({ rows }: { rows: number }) {
  return (
    <div className="grid gap-2" aria-busy aria-label="Working out who owes whom">
      {Array.from({ length: Math.max(rows, 1) }, (_, i) => (
        <div key={i} className="flex items-center justify-between gap-3 py-1">
          <div className="flex min-w-0 items-center gap-2">
            <Skeleton className="size-6 shrink-0 rounded-full" />
            <Skeleton className="h-4 w-24 rounded" />
          </div>
          <Skeleton className="h-4 w-20 shrink-0 rounded" />
        </div>
      ))}
    </div>
  );
}
