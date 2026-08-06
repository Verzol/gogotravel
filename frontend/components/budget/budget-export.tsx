"use client";

import { useState } from "react";
import { Check, Copy, Download } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";

/**
 * Getting the numbers out of the app and into the group chat.
 *
 * What happens today without this is that somebody screenshots the settlement
 * list and posts the image. It works, and then the chat compresses it, and then
 * somebody asks what the third line says. Plain text survives all of that, is
 * searchable, and can be quoted back at the one person who disputes their line.
 *
 * The CSV is the other half of the same idea, for the person who keeps the real
 * accounts in a spreadsheet anyway. There is deliberately **no import** to
 * match: reading a foreign CSV back into expenses and shares is a much larger
 * problem wearing the same word, and a half-working one would put wrong money
 * into a ledger that other people trust.
 */
export function BudgetExport({
  tripId,
  summary,
}: {
  tripId: string;
  /** Built on the server, so what is copied is what was rendered. */
  summary: string;
}) {
  const [copied, setCopied] = useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(summary);
      setCopied(true);
      // Long enough to be read, short enough that the button is ready again
      // before somebody wants to paste it into a second chat.
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard access is refused in plenty of ordinary situations — an
      // insecure origin, a browser policy, a permission prompt someone
      // dismissed. Saying so beats a button that silently did nothing.
      toast.error("Your browser would not let us copy. Select the text instead.");
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-1">
      <Button
        type="button"
        variant="ghost"
        size="sm"
        onClick={copy}
        data-testid="copy-summary"
        className="h-7 px-2 text-xs text-muted-foreground"
      >
        {copied ? (
          <Check className="size-3.5 text-status-confirmed" aria-hidden />
        ) : (
          <Copy className="size-3.5" aria-hidden />
        )}
        {copied ? "Copied" : "Copy summary"}
      </Button>

      {/* A plain link, not a fetch: the browser already knows how to download a
          response with a Content-Disposition on it, and doing it by hand would
          mean holding the whole file in memory to hand it back to the browser
          anyway. */}
      <Button
        type="button"
        variant="ghost"
        size="sm"
        render={
          <a
            href={`/trips/${tripId}/budget/export`}
            download
            data-testid="download-csv"
          />
        }
        className="h-7 px-2 text-xs text-muted-foreground"
      >
        <Download className="size-3.5" aria-hidden />
        CSV
      </Button>
    </div>
  );
}
