"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  pointerWithin,
  useDroppable,
  useSensor,
  useSensors,
  type Announcements,
  type CollisionDetection,
  type DragEndEvent,
  type DragStartEvent,
} from "@dnd-kit/core";
import { ArrowUp, Plus, ReceiptText } from "lucide-react";
import { toast } from "sonner";

import { setExpenseCategory } from "@/app/actions/expenses";
import { ExpenseDialog } from "@/components/budget/expense-dialog";
import { ExpenseRow } from "@/components/budget/expense-row";
import { QuickAddExpense } from "@/components/budget/quick-add-expense";
import { SelectInput } from "@/components/shared/select-input";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { sectionDroppableId, sectionKeyOf } from "@/lib/budget/board";
import {
  UNCATEGORISED,
  categoryBand,
  categoryKey,
  categorySections,
  categoryValue,
} from "@/lib/budget/categories";
import { inLedger } from "@/lib/budget/ledger";
import type { ExpenseWithShares, MemberWithProfile } from "@/lib/data/types";
import { formatCents } from "@/lib/format";
import { GENERIC_ERROR, idleState } from "@/lib/forms";
import { cn } from "@/lib/utils";

/**
/** Sentinel for the "invent a category" option in the quick-add picker. */
const NEW_CATEGORY = "__new__";

/**
 * The trip's costs as a board, one section per category (F6).
 *
 * **This is the fourth shape this screen has had, and the reasons are worth
 * keeping in order.** It was a drag-and-drop board of category columns; that was
 * cut on 2026-08-06 on the argument that filing a cost under "Food" is the least
 * frequent job on the page and was taking the most surface. It became a
 * date-grouped list, then a board of one column per day. It is a category board
 * again.
 *
 * **What changed is the argument, not the mechanism.** The 2026-08-06 reasoning
 * measured the *writing* gesture and found it rare. It never measured the
 * *reading* one, which is the question the tab exists for: what is this trip
 * costing us, and on what. Sections that are always on screen answer it without
 * a filter, a chart or a click, and the drag is what keeps that answer true.
 * `CategorySplit` on the spend meter is the same rows cut the same way — the
 * board is where you fix it, the bar is where you read the proportions.
 *
 * **The day is gone from this screen.** `spent_on` is still written — quick-add
 * stamps today, the dialog can back-date, the export prints it — but nothing
 * here shows it, and a row that needs a date in words carries it in its note.
 * Days as an axis planned well and grouped badly: on a ten-day trip the
 * comparison anybody wanted was between kinds of cost, not between Tuesday and
 * Wednesday.
 *
 * The alternative axis was a commitment ladder — idea, priced, paid — which is
 * already implied by the draft rules and needs no schema either. It fails on its
 * most important column: dropping a card into "paid" has to say *who* paid, and
 * nothing can infer that. Defaulting to the fund is precisely what quick-add
 * refuses to do, because it would put a number nobody agreed to into everyone's
 * balance. An axis whose drop cannot answer its own question is not an axis.
 *
 * **Sections are full-width bands stacked down the page, not kanban columns.**
 * The trip layout caps content at `max-w-5xl`, and the money rail beside this
 * board takes 18rem of it — three narrow columns, on the screen whose argument
 * is seeing every kind of cost at once. A band gives each row the width to print
 * a description, a rate, an amount and two pickers without truncating any of
 * them, and it costs no horizontal scrolling.
 *
 * **One DOM at every width.** Same sections, same cards, one container class.
 * Rendering a separate mobile list would double every `data-testid` on the page
 * and make each of suite K's locators ambiguous.
 *
 * **Drag starts from a grip, never from the card.** These cards carry two
 * pickers, an inline amount field and three chips that become forms; a
 * card-wide activation distance would fight all of them, and on touch it would
 * fight the page scroll as well.
 *
 * Categories are not stored anywhere. They are the starter set plus whatever
 * this trip has already used (lib/budget/categories.ts), which is why inventing
 * one is just typing a name.
 */
export function ExpenseBoard({
  tripId,
  expenses: serverExpenses,
  members,
  activities,
  currency,
  viewerId,
  isOrganizer,
  closed,
}: {
  tripId: string;
  expenses: ExpenseWithShares[];
  members: MemberWithProfile[];
  /** Everything on the timeline, so a card can say which outing it belongs to. */
  activities: { id: string; title: string }[];
  currency: string;
  viewerId: string;
  isOrganizer: boolean;
  /**
   * The book is closed: the board stays, everything that writes to it goes.
   *
   * Folded into each card's `canManage` rather than checked separately, for the
   * same reason the permission itself is — the question a control asks is "may
   * I be pressed", and a closed book is one more reason the answer is no. It
   * also disables every droppable, because a drag that will be refused is worse
   * than one that was never offered.
   */
  closed: boolean;
}) {
  const [expenses, setExpenses] = useState(serverExpenses);
  const [inventing, setInventing] = useState(false);
  const [invented, setInvented] = useState<string[]>([]);
  const [wantDrafts, setWantDrafts] = useState(false);
  const [newCategory, setNewCategory] = useState<string | null>(null);
  const [inFlight, setInFlight] = useState(0);
  const [draggingId, setDraggingId] = useState<string | null>(null);

  /**
   * Changes this board has painted that the server has not confirmed yet.
   *
   * Without this, a move is undone at random. Two server actions in quick
   * succession — a drag, then the category picker on another row — each call
   * `revalidatePath`, and the two RSC payloads are **not** guaranteed to arrive
   * in the order they were asked for. Under load the older one lands last, an
   * effect that blindly trusts "whatever arrived most recently" writes the
   * previous value back, and nothing ever corrects it because the newer payload
   * has already been and gone. On screen the card simply walks back to where it
   * came from, some of the time, with no error — which is the worst way for a
   * write to fail.
   *
   * So the server is the truth about everything *except* the changes still in
   * flight. An entry is dropped the moment a payload agrees with it, or the card
   * disappears, or the action comes back refused.
   *
   * TimelineBoard has the same shape and the same hole; it has not been changed
   * here because it is Phase 1 code with its own specs, but the bug is real
   * there too (REG-13).
   */
  const pendingCategory = useRef(new Map<string, string | null>());

  const reconcile = useCallback((server: ExpenseWithShares[]) => {
    const categories = pendingCategory.current;
    if (categories.size === 0) return server;

    const alive = new Set(server.map((expense) => expense.id));
    for (const id of [...categories.keys()]) if (!alive.has(id)) categories.delete(id);

    return server.map((expense) => {
      if (!categories.has(expense.id)) return expense;

      const wanted = categories.get(expense.id) ?? null;
      if (expense.category === wanted) {
        categories.delete(expense.id);
        return expense;
      }
      return { ...expense, category: wanted };
    });
  }, []);

  const latest = useRef(serverExpenses);
  useEffect(() => {
    if (latest.current !== serverExpenses) {
      latest.current = serverExpenses;
      setExpenses(reconcile(serverExpenses));
    }
  }, [serverExpenses, reconcile]);

  /**
   * Every section the board draws, whether or not it holds anything.
   *
   * An empty section has to exist *before* there is anything in it, or there is
   * nowhere to drop — the whole difference between a board and a grouped list.
   */
  const sections = useMemo(() => {
    const used = [...expenses.map((e) => e.category), ...invented];
    return categorySections(used);
  }, [expenses, invented]);

  /**
   * The bands, which is `sections` minus an *empty* unfiled pile.
   *
   * The rule above — a section exists before anything is in it — is about
   * having somewhere to drop the first cost of a kind. The unfiled pile is not
   * a kind, it is the absence of one, and nobody ever needs to drop something
   * into it: a row leaves that pile and never arrives there by hand. So an
   * empty one has no job, and since 2026-08-11 it sits *first* rather than
   * last, where an always-on empty band would push Food down the page on every
   * trip that had bothered to file anything.
   *
   * `sections` is unchanged and still carries it, because the pickers need
   * "Uncategorised" as a choice — un-filing a row is a real thing to want, and
   * a select whose options depend on what is currently on screen is a select
   * that loses an option the moment you use it.
   */
  const bands = useMemo(
    () =>
      sections.filter(
        (name) =>
          categoryKey(name) !== categoryKey(UNCATEGORISED) ||
          expenses.some(
            (e) => categoryKey(e.category) === categoryKey(UNCATEGORISED),
          ),
      ),
    [sections, expenses],
  );

  const draftCount = useMemo(
    () => expenses.filter((expense) => !inLedger(expense)).length,
    [expenses],
  );

  /**
   * **One filter, and it is off unless there is something to find (2026-08-13).**
   *
   * There were three pills — All, Needs info, Mine — and two of them were paying
   * rent on a row that is on screen for the whole life of a trip. "All" existed
   * only to undo the other two; "Mine" answered a question the board is not
   * really for, since every card already names who paid and who is sharing once
   * it is opened. What is left is the one jump nothing else offers.
   *
   * "Needs info" earns its place because quick-add can leave a line with no
   * amount, and those drafts scatter across every band. The nudge on the meter
   * can only ever say *how many* are outstanding, never where; this is how you
   * get to them.
   *
   * There is no category filter and there should not be: every category is a
   * band and all of them are on screen at once, so filtering to one would hide
   * the comparison the board exists to make. Same argument that retired the day
   * strip, applied to the axis that replaced it.
   */
  // Derived rather than stored, and that is what stops the board stranding
  // itself: pricing the last draft takes `draftCount` to zero and the chip
  // unmounts, so a stored `true` would leave the list filtered to nothing with
  // the control that turns it off no longer on screen.
  const onlyDrafts = wantDrafts && draftCount > 0;

  const visible = useMemo(
    () => (onlyDrafts ? expenses.filter((expense) => !inLedger(expense)) : expenses),
    [expenses, onlyDrafts],
  );

  /**
   * The visible cards, bucketed by folded category key.
   *
   * `categoryKey` and never `===`: the column is free text, so "Food" and "food"
   * are two strings and one section. The server already orders these rows (most
   * recent date, then most recently created), and bucketing preserves that — so
   * there is no second sort here to disagree with the first.
   */
  const bySection = useMemo(() => {
    const buckets = new Map<string, ExpenseWithShares[]>();
    for (const expense of visible) {
      const key = categoryKey(expense.category);
      const bucket = buckets.get(key);
      if (bucket) bucket.push(expense);
      else buckets.set(key, [expense]);
    }
    return buckets;
  }, [visible]);

  /**
   * What each section comes to.
   *
   * Computed from **every** card the board holds, not from the filtered ones: a
   * heading that changed its number when a filter was applied would stop being a
   * fact about that category. Priced rows only, drafts included — the same rule
   * `getTripBudget` uses for the trip total and for `byCategory`, so the bands,
   * the breakdown bar and the money bar above them cannot disagree.
   *
   * Local rather than a server prop, because a drag has to move both totals the
   * instant the card lands. A server figure would sit wrong until the
   * revalidation caught up, which is exactly long enough to be noticed.
   */
  const sectionTotals = useMemo(() => {
    const totals = new Map<string, number>();
    for (const expense of expenses) {
      if (expense.amount_cents === null) continue;
      const key = categoryKey(expense.category);
      totals.set(key, (totals.get(key) ?? 0) + expense.amount_cents);
    }
    return totals;
  }, [expenses]);

  const dragging = draggingId
    ? expenses.find((expense) => expense.id === draggingId)
    : undefined;

  const sensors = useSensors(
    // A small distance even behind a grip: it keeps a tap on the handle from
    // registering as a zero-length drag, which would otherwise swallow the
    // focus a keyboard user just moved there.
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor),
  );

  /**
   * File one card under another category. The board's only drag, and also what
   * the picker on each row calls.
   *
   * Owned here rather than in the picker so the optimistic paint, the override
   * map and the `data-saving` flag are all raised in **one** event handler, and
   * therefore in one React batch. That is not tidiness: when the paint lived in
   * the picker's own transition and the flag lived here, React could render the
   * new value before the flag, and a spec reading "the value changed, and
   * nothing is saving" got a true answer to both while the write was still in
   * the air. See CategorySelect.
   */
  function fileUnder(expenseId: string, category: string | null) {
    const previous = expenses;
    pendingCategory.current.set(expenseId, category);
    setExpenses((current) =>
      current.map((expense) =>
        expense.id === expenseId ? { ...expense, category } : expense,
      ),
    );
    setInFlight((n) => n + 1);

    const formData = new FormData();
    formData.set("tripId", tripId);
    formData.set("expenseId", expenseId);
    formData.set("category", category ?? "");

    void setExpenseCategory(idleState, formData)
      .then((result) => {
        if (result.ok) return;
        pendingCategory.current.delete(expenseId);
        setExpenses(previous);
        toast.error(result.error ?? GENERIC_ERROR);
      })
      .catch(() => {
        pendingCategory.current.delete(expenseId);
        setExpenses(previous);
        toast.error(GENERIC_ERROR);
      })
      .finally(() => setInFlight((n) => n - 1));
  }

  function handleDragEnd({ active, over }: DragEndEvent) {
    setDraggingId(null);
    if (!over) return;

    const key = sectionKeyOf(String(over.id));
    if (key === undefined) return;

    const expense = expenses.find((row) => row.id === String(active.id));
    // A drop back where it started is not a write. Skipping it saves a round
    // trip and, more usefully, keeps the board from flashing `data-saving` for
    // a move that did not happen.
    if (!expense || categoryKey(expense.category) === key) return;

    // The section's own casing is what gets stored, so dropping onto "Food"
    // files the row as "Food" and never as the folded "food" the droppable id
    // carries.
    const name = sections.find((section) => categoryKey(section) === key);
    if (name === undefined) return;

    fileUnder(expense.id, categoryValue(name));
  }

  function invent(name: string) {
    const trimmed = name.trim();
    setInventing(false);
    if (trimmed === "") return;
    if (!sections.some((s) => categoryKey(s) === categoryKey(trimmed))) {
      setInvented((current) => [...current, trimmed]);
    }
    setNewCategory(trimmed);
  }

  return (
    <div
      data-testid="expense-board"
      // The one observable difference between "painted" and "written".
      //
      // A drag or a category change repaints from local state at once and only
      // then tells the server, so anything asserting on the board — a spec, or
      // a person deciding it is safe to close the tab — is reading an intention
      // rather than a fact. TC-K09 reloads to prove a change survived, and the
      // reload was cancelling the request it was meant to be checking: an
      // assertion against the optimistic paint passes instantly, so the
      // navigation happened while the write was still in flight, and the change
      // came back undone. Nothing was wrong with the write (REG-16).
      data-saving={inFlight > 0 ? "true" : undefined}
      className="grid gap-4"
    >
      {/* The primary gesture on this page, so it leads it. Typing a line and
          pressing Enter is what logging a cost should cost; everything else
          here is for reading back what was logged.

          **This was briefly a full composer — description, unit price,
          quantity, total, payer, note — and it was cut back the same day
          (2026-08-10).** The arithmetic did need somewhere better to live, but
          not here: a create form with six fields is six decisions taken at the
          till, and the whole argument for one box and Enter is that only one of
          them is knowable then. The numbers belong on the row, where the answer
          arrives later and the cells sit in a column you can read down.

          The dialog sits at the end of this band rather than above it under a
          heading of its own. There used to be a "Where the money went" label
          and a filled button on a line by themselves — a whole band of chrome
          naming something the tab already names.

          **The row is ordered as the journey runs (2026-08-12):** the line, then
          the category it is filed under, then — pushed to the far edge — the
          long way round. The submit control used to sit *between* the box and
          the picker, which put "keep it" before "file it"; it is inside the
          field now, where the Enter it stands in for is. */}
      <div className={cn("flex flex-wrap items-center gap-2", closed && "hidden")}>
        <div className="min-w-56 flex-1">
          <QuickAddExpense tripId={tripId} currency={currency} category={newCategory} />
        </div>

        {inventing ? (
          <NewCategoryInput onDone={invent} />
        ) : (
          <SelectInput
            value={newCategory ?? UNCATEGORISED}
            onValueChange={(chosen) => {
              if (chosen === NEW_CATEGORY) {
                setInventing(true);
                return;
              }
              setNewCategory(categoryValue(chosen));
            }}
            aria-label="Category for the next expense"
            data-testid="quick-add-category"
            className="h-10 w-40"
            options={[
              ...sections.map((name) => ({ value: name, label: name })),
              { value: NEW_CATEGORY, label: "New category…" },
            ]}
          />
        )}

        {/* The long way round, for uneven splits and back-dating. Last, and
            still a ghost button: it is the escape hatch from the box, not a
            rival to it. No `ml-auto` — the box is `flex-1` and has already
            eaten the free space, so pushing this right would push nothing. */}
        <ExpenseDialog
          tripId={tripId}
          members={members}
          activities={activities}
          currency={currency}
          viewerId={viewerId}
        />
      </div>

      {expenses.length === 0 ? (
        <EmptyLedger closed={closed} />
      ) : (
        <>
          {/* The whole row is gone on a board where nothing is missing an
              amount, which is the state a well-kept trip is in most of the
              time. A permanent control that is usually a no-op is chrome; one
              that appears exactly when it has something to do is a prompt. */}
          {draftCount > 0 && (
            <div className="flex flex-wrap items-center gap-1">
              <button
                type="button"
                aria-pressed={onlyDrafts}
                onClick={() => setWantDrafts((current) => !current)}
                data-testid="filter-drafts"
                className={cn(
                  "cursor-pointer rounded-full px-2.5 py-1 text-xs font-medium transition-colors",
                  onlyDrafts
                    ? "bg-secondary text-secondary-foreground"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                Needs info
                <span className="tabular ml-1 text-[0.6875rem]">{draftCount}</span>
              </button>
            </div>
          )}

          <DndContext
            // Without an explicit id, dnd-kit numbers its aria-describedby
            // target from a module counter that starts over on the client — the
            // server says DndDescribedBy-0, the browser says -1, and React
            // reports it as a hydration mismatch. TC-F10 fails on any console
            // warning at all.
            id="budget"
            sensors={sensors}
            collisionDetection={preferSections}
            accessibility={{ announcements: announcementsFor(expenses, sections) }}
            onDragStart={({ active }: DragStartEvent) =>
              setDraggingId(String(active.id))
            }
            onDragCancel={() => setDraggingId(null)}
            onDragEnd={handleDragEnd}
          >
            {/* Full-width bands stacked down the page — see the note on the
                component. One container class, one DOM at every width. */}
            <div className="grid gap-3">
              {bands.map((name) => (
                <CategoryBand
                  key={categoryKey(name)}
                  name={name}
                  totalCents={sectionTotals.get(categoryKey(name)) ?? 0}
                  currency={currency}
                  disabled={closed}
                >
                  {(bySection.get(categoryKey(name)) ?? []).map((expense) => (
                    <ExpenseRow
                      key={expense.id}
                      tripId={tripId}
                      expense={expense}
                      members={members}
                      activities={activities}
                      sections={sections}
                      // The band's own figure, so a row can say what fraction
                      // of it this cost was. Computed once per band above
                      // rather than per row, and from every card rather than
                      // the filtered ones — a share that changed when a filter
                      // was applied would stop being a fact.
                      categoryTotalCents={sectionTotals.get(categoryKey(name)) ?? 0}
                      currency={currency}
                      viewerId={viewerId}
                      onCategoryChanged={fileUnder}
                      // Matches what the action allows, so no control is shown
                      // that would then be refused (UC-24). An unassigned draft
                      // belongs to the group, which is the point of leaving it
                      // unassigned.
                      canManage={
                        !closed &&
                        (isOrganizer ||
                          expense.payer_id === viewerId ||
                          (expense.paid_from === "member" &&
                            expense.payer_id === null) ||
                          (expense.paid_from === "fund" &&
                            expense.created_by === viewerId))
                      }
                    />
                  ))}
                </CategoryBand>
              ))}
            </div>

            <DragOverlay>
              {dragging && (
                <div className="rotate-1 rounded-lg border border-border bg-card px-2.5 py-2 shadow-lg">
                  <p className="truncate text-sm font-medium">
                    {dragging.description}
                  </p>
                  {dragging.amount_cents !== null && (
                    <p className="tabular text-[0.9375rem] font-semibold">
                      {formatCents(dragging.amount_cents, currency)}
                    </p>
                  )}
                </div>
              )}
            </DragOverlay>
          </DndContext>
        </>
      )}
    </div>
  );
}

/**
 * One category, as a band that can be dropped into.
 *
 * The heading carries the category's total, which is the board's version of a
 * ledger footing: the sections add up, and the money bar above sums the
 * sections. That is the one thing a spreadsheet gives a group that every
 * splitting app takes away.
 *
 * **The band carries its category's hue.** `categoryBand` is the third weight of
 * the one palette `CategorySelect` and `CategorySplit` draw from — same hash, so
 * "Food" cannot be amber on the chip and something else here. The `border-l-4`
 * rule is what actually reads at a glance; the wash behind it is deliberately
 * faint, because rows sit on it and a tinted card on a tinted band is two
 * surfaces fighting.
 *
 * There is no coloured dot in the heading any more. The band *is* the dot now,
 * at four hundred times the area.
 *
 * The drag-over state has to beat the resting tint, which is why it is a ring
 * and not another wash — `bg-primary/5` over an amber band is a colour nobody
 * can name, and "may I drop here" is the one state on this screen that must be
 * unmistakable.
 *
 * An empty band still renders and says so, and collapses to little more than its
 * heading while it does. It is the only thing separating a board from the
 * grouped list this replaced — a group appears once something is in it, and a
 * drop target has to be there *before*, or there is nowhere to drop.
 */
function CategoryBand({
  name,
  totalCents,
  currency,
  disabled,
  children,
}: {
  name: string;
  totalCents: number;
  currency: string;
  disabled: boolean;
  children: React.ReactNode;
}) {
  const { setNodeRef, isOver } = useDroppable({
    id: sectionDroppableId(name),
    disabled,
  });

  const cards = Array.isArray(children) ? children : [children];
  const empty = cards.flat().filter(Boolean).length === 0;

  return (
    <section
      ref={setNodeRef}
      data-testid="category-group"
      data-category={categoryKey(name)}
      className={cn(
        "grid content-start gap-2 rounded-xl border border-l-4 p-2 transition-colors",
        isOver
          ? "border-primary bg-primary/10 ring-2 ring-primary/40"
          : categoryBand(name),
      )}
    >
      <div
        data-testid="category-heading"
        data-category={categoryKey(name)}
        className="flex flex-wrap items-baseline justify-between gap-2 px-1"
      >
        {/* The band still has to out-rank its own rows: a card's total is
            18px, so this is 20px. It led by nothing at all when both were
            14px, and a heading that does not lead is a row. */}
        <h3 className="text-[0.9375rem] font-semibold">{name}</h3>
        <span className="tabular text-xl font-semibold">
          {formatCents(totalCents, currency)}
        </span>
      </div>

      <ul className="grid gap-2" data-testid="expense-list">
        {children}
      </ul>

      {empty && (
        <p className="px-1 pb-1 text-xs text-muted-foreground">
          {disabled ? "Nothing here." : "Drop a cost here."}
        </p>
      )}
    </section>
  );
}

/**
 * Which section the pointer is over — one pass, and that is the whole trick.
 *
 * TimelineBoard needs two passes because it also orders cards *within* a
 * container, so a container droppable covering all of its cards would win every
 * collision and every drop would land at the end. This board does not reorder:
 * `expenses` has no sort column, adding one would mean a migration plus the
 * flat-index machinery in lib/timeline/reorder.ts, and the order of costs
 * within a category carries no information anybody reads.
 *
 * `closestCenter` as the fallback because `pointerWithin` has nothing to say
 * for the keyboard sensor, which never has a pointer.
 */
const preferSections: CollisionDetection = (args) => {
  const within = pointerWithin(args);
  return within.length ? within : closestCenter(args);
};

/**
 * What a screen reader hears. dnd-kit ships defaults, but they say "draggable
 * item" and a position number — useless when the thing being moved has a name
 * and the destination is a category.
 *
 * The destination is named in the casing the section is displayed in, resolved
 * back from the folded key the droppable id carries.
 */
function announcementsFor(
  expenses: ExpenseWithShares[],
  sections: string[],
): Announcements {
  const name = (id: string | number) =>
    expenses.find((expense) => expense.id === String(id))?.description ?? "expense";

  const where = (id: string | number | undefined) => {
    if (id === undefined) return null;
    const key = sectionKeyOf(String(id));
    if (key === undefined) return null;
    return sections.find((section) => categoryKey(section) === key) ?? null;
  };

  return {
    onDragStart: ({ active }) => `Picked up ${name(active.id)}.`,
    onDragOver: ({ active, over }) => {
      const there = where(over?.id);
      return there
        ? `${name(active.id)} is over ${there}.`
        : `${name(active.id)} is not over a category.`;
    },
    onDragEnd: ({ active, over }) => {
      const there = where(over?.id);
      return there
        ? `${name(active.id)} dropped on ${there}.`
        : `${name(active.id)} returned to where it was.`;
    },
    onDragCancel: ({ active }) => `Move cancelled. ${name(active.id)} stayed put.`,
  };
}

/**
 * The first thing anybody sees on this page.
 *
 * A large quiet glyph rather than an illustration: there are no illustration
 * assets in this repo and no pipeline for them, and a lucide icon at size is
 * the same language every other icon on the page is drawn in. The arrow is the
 * whole point of the block — the box it points at is directly above, and the
 * one thing a first-time reader needs is to know that box is where this starts.
 *
 * It stands in for the sections entirely rather than sitting above them. Six
 * empty bands each inviting a drop, on a trip with nothing to drag, is a screen
 * of drop targets and no instruction.
 */
function EmptyLedger({ closed }: { closed: boolean }) {
  return (
    <div className="grid justify-items-center gap-2 rounded-xl border border-dashed border-border px-4 py-8 text-center">
      <ReceiptText className="size-8 text-muted-foreground/40" aria-hidden />
      <p className="text-sm font-medium">No costs logged yet</p>
      {/* A closed book has no box to point at, so it gets the fact and not the
          invitation. Pointing somewhere nothing is, is worse than saying less. */}
      {closed ? (
        <p className="max-w-xs text-[0.8125rem] text-muted-foreground">
          The budget was closed before anything was logged.
        </p>
      ) : (
        <>
          <p className="max-w-xs text-[0.8125rem] text-muted-foreground">
            Type what somebody paid for — &ldquo;Dinner 450k&rdquo; — and sort
            out who covered it afterwards.
          </p>
          <p className="flex items-center gap-1 text-xs text-muted-foreground">
            <ArrowUp className="size-3.5" aria-hidden />
            Start in the box above
          </p>
        </>
      )}
    </div>
  );
}

/**
 * Invent a category by typing its name.
 *
 * **This is not a `<form>`, and that is load-bearing.** It sits inside the
 * composer's form, and a nested `<form>` is invalid HTML — the parser cannot
 * produce one, so browsers are under no obligation to behave sensibly when
 * React builds one through the DOM API. Chrome does not: pressing Enter in the
 * inner field submitted *neither* form, silently, and the category came out
 * unset. TC-K20 caught it because it is the only spec that invents a name; the
 * "Add" button worked the whole time, which is what made it look like anything
 * but a form bug.
 *
 * So: a plain `<div>`, Enter handled by hand, and `type="button"` on the button
 * so it cannot become the composer's default submit control.
 */
function NewCategoryInput({ onDone }: { onDone: (name: string) => void }) {
  const [name, setName] = useState("");

  return (
    <div className="flex items-center gap-2">
      <Input
        autoFocus
        value={name}
        maxLength={40}
        onChange={(event) => setName(event.target.value)}
        onKeyDown={(event) => {
          if (event.key !== "Enter") return;
          // Without this the keypress reaches the composer's form and submits
          // a half-typed expense instead of naming a category.
          event.preventDefault();
          onDone(name);
        }}
        onBlur={() => onDone(name)}
        placeholder="Diving gear"
        aria-label="New category name"
        className="h-10 max-w-40"
      />
      <Button
        type="button"
        size="sm"
        variant="secondary"
        className="h-10"
        onClick={() => onDone(name)}
      >
        <Plus className="size-4" aria-hidden />
        Add
      </Button>
    </div>
  );
}
