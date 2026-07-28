import type { Metadata } from "next";
import { Wallet } from "lucide-react";

import { ComingSoon } from "@/components/shared/coming-soon";

export const metadata: Metadata = { title: "Budget" };

/** F6 — expenses and expense_shares don't exist yet. */
export default function BudgetPage() {
  return (
    <ComingSoon
      icon={Wallet}
      title="Splitting costs lands in Phase 2"
      description="Log what everyone paid, split it however you agreed, and settle up in the fewest possible transfers."
      phase="Phase 2"
    />
  );
}
