import { Skeleton } from "@/components/ui/skeleton";

/**
 * What the budget tab shows while its data is in flight.
 *
 * **This boundary sits under the trip layout, never above it.** `loading.tsx`
 * wraps the segment's page and everything below it; the layout stays outside.
 * That matters here for a reason that has nothing to do with speed: the layout
 * is where `getTripContext()` runs and where a non-member gets `notFound()`,
 * and a Suspense boundary above it would let the shell flush first — committing
 * **200** before the throw ever happens. TC-B17 asserts the status as well as
 * the copy. See app/not-found.tsx.
 *
 * **Every size in here was measured against the rendered page, not estimated**
 * (2026-08-10). The first version of this file was written to look right, and
 * it got the two things wrong that a skeleton has to get right:
 *
 *   - **It had the first two rows in the wrong order** — filter pills above the
 *     entry box, where the real board puts the entry box first. So the swap
 *     flipped two rows past each other at the very top of the content, which is
 *     exactly where somebody is looking. (The pills themselves are gone from
 *     this file since 2026-08-13 — see the note where they were.)
 *   - Its cards were roughly half height (a guess) against the real 108px, and
 *     its three rail panels were identical ~150px blocks against a real
 *     385 / 637 / 331.
 *
 * The measurements, at 1440x900 with the rail beside the board, **re-measured
 * on 2026-08-11** after the expense row became a single line:
 *
 *     composer row  40px      filter chip   24px (conditional — not drawn)
 *     band heading  28px      expense card  50px       bands: grid gap-3
 *     band, empty   82px      band, 1 card  104px      band padding: p-2
 *     rail 288px wide, panels 318 / 331 / 599   (trip so far, pot, settling up)
 *
 * **The panels are in the rail's order and the rail was reordered on
 * 2026-08-13** — the pot moved above settling up, so these three numbers moved
 * with it. Getting the order wrong is the same failure as getting a height
 * wrong, and a louder one: two panels swapping places on arrival moves
 * everything between them.
 *
 * **The hero panel moved 385 → 318, and the 67px is a measured delta rather
 * than a fresh reading.** One trip — five categories, a budget, a deposit
 * target, two members, one draft — was rendered three times: 446px before any
 * of this, 428px after the breakdown was promoted and the draft nudge cut to a
 * count, 379px after the committed line stopped being printed on trips where it
 * equals the paid figure. Nothing else about that trip changed between the
 * readings, so 385 − 67 keeps the constant based on the trip the other two
 * numbers were taken against. Replacing 385 with 379 outright would have
 * quietly re-based it on a richer trip than its two neighbours.
 *
 * **Settling up moved 637 → 599 the same way**, measured on that same trip:
 * 432px with the bank surface, 394px once the payment-details field came off
 * the bottom of the panel. The Suspense boundary went with it, so this panel no
 * longer has a fallback of its own to keep in step — `SettlingUpSkeleton` was
 * deleted along with the wrapper it sized.
 *
 * The pieces inside it, for the next person who moves any of them: the category
 * breakdown grew 130 → 143px (a hairline, `pt-2.5`, and a legend that reads at
 * `text-sm`), the draft nudge shrank 48 → 16px (three wrapped lines to one),
 * and the committed line is worth ~49px with its gap on the trips that still
 * draw it. A legend row is 20px at both type sizes — the line box does not move
 * between `text-[0.8125rem]` and `text-sm` at this leading, which is worth
 * knowing before assuming a type change costs height.
 *
 * **The card halved, from 108px to 50px**, which is the whole point of that
 * change and therefore the whole reason this file had to move with it. A
 * skeleton drawing 108px cards under a board that draws 50px ones does not fail
 * quietly — it drops every band below the first by more than a card's height
 * the instant the data lands, which is worse than having drawn nothing.
 *
 * Counts cannot be measured, because nothing here knows how many expenses
 * exist. They are chosen for **the fold** rather than the document: the viewport
 * is 900px and the trip header takes ~197px, so what a person actually sees is
 * the composer, the pills, and the first three or four bands. Below that the
 * page grows when the data lands, and nobody watching the top of the screen can
 * tell.
 *
 * `h-[50px]` on the card is a measured constant rather than a stack of lines
 * that happens to add up. The rule elsewhere in this file is that a skeleton
 * draws the real chrome and greys only the text; here the *height* is the whole
 * job, and reproducing a card's internals to arrive at it by accident would be
 * a number just as magic and harder to check.
 */
export default function BudgetLoading() {
  return (
    <div className="grid gap-6" aria-busy aria-label="Loading the budget">
      {/* The pinned strip, below `xl` only — same visibility rule as MoneyBar. */}
      <div className="flex flex-wrap items-center gap-x-8 gap-y-3 rounded-xl border border-border bg-card px-4 py-3 xl:hidden">
        {[0, 1, 2].map((i) => (
          <div key={i} className="grid gap-1.5">
            <Skeleton className="h-3 w-16 rounded" />
            <Skeleton className="h-6 w-24 rounded" />
          </div>
        ))}
      </div>

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_18rem] xl:items-start">
        <div className="grid gap-4">
          {/* Entry box, category picker, "Add an expense". 40px, and it comes
              first — this is the primary gesture on the page and the board
              leads with it. */}
          <div className="flex flex-wrap items-center gap-2">
            <Skeleton className="h-10 min-w-56 flex-1 rounded-lg" />
            <Skeleton className="h-10 w-40 rounded-lg" />
            <Skeleton className="h-10 w-36 rounded-lg" />
          </div>

          {/* **No filter row here, and its absence is the measurement
              (2026-08-13).** It used to draw three pills at 24px — All, Needs
              info, Mine. There is one chip now and it only renders when
              something on the board has no amount, which is a state this file
              cannot know and a well-kept trip is not in. Drawing it would be
              wrong more often than right, and a skeleton that draws a row the
              page then does not have pulls every band up by 24px plus a gap the
              moment the data lands. */}
          <div className="grid gap-3">
            {[0, 1, 2, 3, 4].map((band) => (
              <section
                key={band}
                className="grid gap-2 rounded-xl border border-l-4 border-border bg-card/40 p-2"
              >
                <div className="flex h-7 items-center justify-between gap-3">
                  <Skeleton className="h-5 w-24 rounded" />
                  <Skeleton className="h-5 w-28 rounded" />
                </div>
                {/* Four in the first band, one in the rest. The first is the
                    only one whose count changes what anybody sees above the
                    fold; the bands below it are there for their chrome. */}
                {(band === 0 ? [0, 1, 2, 3] : [0]).map((card) => (
                  <div
                    key={card}
                    // One line, like the row it stands in for: a description
                    // on the left and the three numbers grouped at the right.
                    className="flex h-[50px] items-center gap-1.5 rounded-lg border border-border bg-card px-3"
                  >
                    <Skeleton className="h-5 w-44 rounded" />
                    <Skeleton className="ml-auto h-6 w-28 rounded" />
                    <Skeleton className="h-6 w-10 rounded" />
                    <Skeleton className="h-7 w-32 rounded" />
                  </div>
                ))}
              </section>
            ))}
          </div>
        </div>

        {/* 318 / 331 / 599 measured, in the rail's own order: the trip so far,
            the pot, settling up. The heights are `min-h` rather than fixed —
            the settling-up panel grows with the roster, so a hard height would
            be right for one trip and wrong for every other. */}
        <aside className="grid content-start gap-4">
          {[
            { h: "min-h-[318px]", hero: true },
            { h: "min-h-[331px]", hero: false },
            { h: "min-h-[599px]", hero: false },
          ].map((panel, i) => (
            <section
              key={i}
              className={`grid content-start gap-2.5 rounded-xl border border-border bg-card p-4 ${panel.h}`}
            >
              <div className="flex items-center gap-2">
                <Skeleton className="size-6 shrink-0 rounded-md" />
                <Skeleton className="h-4 w-24 rounded" />
              </div>

              {panel.hero ? (
                <>
                  {/* The hero panel's real order: the paid figure, the budget
                      bar, the over/under with the target on it, the per-head
                      forecast — then the hairline and the category breakdown,
                      which is the bottom half of this card and not four
                      anonymous grey lines. There is no committed line here
                      because most trips do not draw one: it appears only when
                      something is priced that nobody has paid for yet. */}
                  <Skeleton className="h-8 w-40 rounded" />
                  <Skeleton className="h-1.5 rounded-full" />
                  <Skeleton className="h-3 w-2/5 rounded" />
                  <Skeleton className="h-3 w-3/5 rounded" />
                  <div className="grid gap-2 border-t border-border/70 pt-2.5">
                    <Skeleton className="h-2 rounded-full" />
                    {/* Four legend rows at the measured 20px. Five is the cap
                        before the tail folds into "N more", and a trip with
                        fewer than two categories draws none at all — four is
                        the middle of that range rather than its ceiling. */}
                    {[0, 1, 2, 3].map((row) => (
                      <Skeleton key={row} className="h-5 w-full rounded" />
                    ))}
                  </div>
                </>
              ) : (
                <>
                  <Skeleton className="h-3 w-4/5 rounded" />
                  <Skeleton className="h-2 rounded-full" />
                  {[0, 1, 2, 3].map((line) => (
                    <Skeleton key={line} className="h-3 w-full rounded" />
                  ))}
                </>
              )}
            </section>
          ))}
        </aside>
      </div>
    </div>
  );
}
