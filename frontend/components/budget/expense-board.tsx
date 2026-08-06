"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useTransition } from "react";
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
import { Plus } from "lucide-react";
import { toast } from "sonner";

import { setExpenseCategory } from "@/app/actions/expenses";
import { DayStrip } from "@/components/budget/day-strip";
import { ExpenseRow } from "@/components/budget/expense-row";
import { QuickAddExpense } from "@/components/budget/quick-add-expense";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  categoryKey,
  categorySections,
  categorySwatch,
  categoryValue,
} from "@/lib/budget/categories";
import { inLedger } from "@/lib/budget/ledger";
import type { DaySpend } from "@/lib/data/expenses";
import type { ExpenseWithShares, MemberWithProfile } from "@/lib/data/types";
import { formatCents } from "@/lib/format";
import { GENERIC_ERROR, idleState } from "@/lib/forms";
import { cn } from "@/lib/utils";

const SECTION_PREFIX = "section:";

/**
 * What the list is showing.
 *
 * "Needs info" is the one that earns its place. Quick-add deliberately leaves
 * the paying side unassigned, so every line typed at a till is a draft until
 * somebody comes back to it — and the nudge on the meter could only ever say
 * *how many* were outstanding, never where. Finding three of them meant reading
 * every section. This is the jump.
 */
const FILTERS = [
  { key: "all", label: "All" },
  { key: "drafts", label: "Needs info" },
  { key: "mine", label: "Mine" },
] as const;

type FilterKey = (typeof FILTERS)[number]["key"];

/**
 * The expense list, grouped into categories you can drag between (F6).
 *
 * A list rather than a kanban board, on purpose. Columns are good at sorting a
 * pile and bad at being a ledger — and at forty expenses the question people
 * actually ask is "what did we spend", which reads down a single column and
 * does not read across five. So: one chronological list, cut into sections,
 * with the drag surface spanning all of them.
 *
 * Sections are not stored anywhere. They are the starter set plus whatever this
 * trip has already used (lib/budget/categories.ts), which is why inventing one
 * is just typing a name — and why an empty custom section only lives as long as
 * this page does, until something is dropped into it.
 *
 * The drop paints immediately from local state and the server is told
 * afterwards; a refusal puts the card back and says why. Same contract as
 * TimelineBoard, for the same reason: a drag that silently did nothing is
 * indistinguishable from a broken one.
 */
export function ExpenseBoard({
  tripId,
  expenses: serverExpenses,
  members,
  activities,
  byDay,
  currency,
  viewerId,
  isOrganizer,
}: {
  tripId: string;
  expenses: ExpenseWithShares[];
  members: MemberWithProfile[];
  /** Everything on the timeline, so a row can say which outing it belongs to. */
  activities: { id: string; title: string }[];
  /** Totals per date, worked out server-side so the rule lives in one place. */
  byDay: DaySpend[];
  currency: string;
  viewerId: string;
  isOrganizer: boolean;
}) {
  const [expenses, setExpenses] = useState(serverExpenses);
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [inventing, setInventing] = useState(false);
  const [invented, setInvented] = useState<string[]>([]);
  const [filter, setFilter] = useState<FilterKey>("all");
  const [day, setDay] = useState<string | null>(null);
  const [saving, startTransition] = useTransition();

  /**
   * Moves this board has painted that the server has not confirmed yet.
   *
   * Without this, a drop is undone at random. Two server actions in quick
   * succession — quick-add, then the drag — each call revalidatePath, and the
   * two RSC payloads are not guaranteed to arrive in the order they were asked
   * for. Under load the older one lands last, an effect that blindly trusts
   * "whatever arrived most recently" writes the pre-drag category back, and
   * nothing ever corrects it because the newer payload has already been and
   * gone. On screen the card simply walks back to where it came from, some of
   * the time, with no error — which is the worst way for a write to fail.
   *
   * So the server is the truth about everything *except* the moves still in
   * flight. An override is dropped the moment a payload agrees with it, or the
   * row disappears, or the action comes back refused.
   *
   * TimelineBoard has the same shape and the same hole; it has not been changed
   * here because it is Phase 1 code with its own specs, but the bug is real
   * there too.
   */
  const pending = useRef(new Map<string, string | null>());

  const reconcile = useCallback((server: ExpenseWithShares[]) => {
    const overrides = pending.current;
    if (overrides.size === 0) return server;

    const alive = new Set(server.map((expense) => expense.id));
    for (const id of [...overrides.keys()]) {
      if (!alive.has(id)) overrides.delete(id);
    }

    return server.map((expense) => {
      if (!overrides.has(expense.id)) return expense;
      const wanted = overrides.get(expense.id) ?? null;
      if (expense.category === wanted) {
        overrides.delete(expense.id);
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

  const sensors = useSensors(
    // 8px before a drag starts, so a tap on the row's own controls stays a tap.
    useSensor(PointerSensor, { activationConstraint: { distance: 8 } }),
    useSensor(KeyboardSensor),
  );

  const sections = useMemo(() => {
    const used = [...expenses.map((e) => e.category), ...invented];
    return categorySections(used);
  }, [expenses, invented]);

  /**
   * The rows a filter lets through. Sections are still built from *every*
   * expense above, so switching the filter never reshuffles the board — only
   * what is inside it.
   */
  const visible = useMemo(() => {
    let rows = expenses;

    // The day strip and the chips are two filters, not two modes: picking a day
    // and then "Needs info" is the useful combination — "what did we not
    // finish writing down on the day everything went wrong".
    if (day !== null) {
      rows = rows.filter((expense) => (expense.spent_on ?? "undated") === day);
    }

    if (filter === "drafts") return rows.filter((expense) => !inLedger(expense));
    if (filter === "mine") {
      return rows.filter(
        (expense) =>
          expense.payer_id === viewerId ||
          expense.shares.some((share) => share.user_id === viewerId),
      );
    }
    return rows;
  }, [expenses, filter, day, viewerId]);

  /** True whenever the board is showing a subset of what it holds. */
  const filtered = filter !== "all" || day !== null;

  const draftCount = useMemo(
    () => expenses.filter((expense) => !inLedger(expense)).length,
    [expenses],
  );

  const byId = useMemo(
    () => new Map(expenses.map((expense) => [expense.id, expense])),
    [expenses],
  );
  const dragging = draggingId ? byId.get(draggingId) : undefined;

  function handleDragEnd({ active, over }: DragEndEvent) {
    setDraggingId(null);
    if (!over) return;

    const overId = String(over.id);
    if (!overId.startsWith(SECTION_PREFIX)) return;

    const section = overId.slice(SECTION_PREFIX.length);
    const category = categoryValue(section);
    const expenseId = String(active.id);
    const moved = byId.get(expenseId);
    if (!moved || moved.category === category) return;

    const previous = expenses;
    pending.current.set(expenseId, category);
    setExpenses((current) =>
      current.map((expense) =>
        expense.id === expenseId ? { ...expense, category } : expense,
      ),
    );

    const formData = new FormData();
    formData.set("tripId", tripId);
    formData.set("expenseId", expenseId);
    formData.set("category", category ?? "");

    startTransition(async () => {
      const result = await setExpenseCategory(idleState, formData);
      if (!result.ok) {
        pending.current.delete(expenseId);
        setExpenses(previous);
        toast.error(result.error ?? GENERIC_ERROR);
      }
    });
  }

  function invent(name: string) {
    const trimmed = name.trim();
    setInventing(false);
    if (trimmed === "" || sections.includes(trimmed)) return;
    setInvented((current) => [...current, trimmed]);
  }

  return (
    <DndContext
      // Without an explicit id, dnd-kit numbers its aria-describedby target
      // from a module counter that starts over on the client — the server says
      // DndDescribedBy-0, the browser says -1, and React reports a hydration
      // mismatch. TC-F10 fails on any console warning at all.
      id="budget"
      sensors={sensors}
      collisionDetection={preferSections}
      accessibility={{ announcements: announcementsFor(expenses) }}
      onDragStart={({ active }: DragStartEvent) => setDraggingId(String(active.id))}
      onDragCancel={() => setDraggingId(null)}
      onDragEnd={handleDragEnd}
    >
      <div
        data-testid="expense-board"
        // The one observable difference between "painted" and "written".
        //
        // A drop repaints from local state at once and only then tells the
        // server, so anything asserting on the board — a spec, or a person
        // deciding it is safe to close the tab — is reading an intention rather
        // than a fact. TC-K09 reloads to prove the move survived, and the
        // reload was cancelling the request it was meant to be checking: two
        // assertions against the optimistic paint pass instantly, so the
        // navigation happened while the write was still in flight, and the move
        // came back undone. Nothing was wrong with the write.
        data-saving={saving ? "true" : undefined}
        className="grid gap-3"
      >
        {expenses.length > 0 && (
          <DayStrip days={byDay} selected={day} onSelect={setDay} currency={currency} />
        )}

        {expenses.length > 0 && (
          <div
            role="group"
            aria-label="Filter expenses"
            className="flex flex-wrap items-center gap-1"
          >
            {FILTERS.map(({ key, label }) => (
              <button
                key={key}
                type="button"
                aria-pressed={filter === key}
                onClick={() => setFilter(key)}
                data-testid={`filter-${key}`}
                className={cn(
                  "cursor-pointer rounded-full px-2.5 py-1 text-xs font-medium transition-colors",
                  filter === key
                    ? "bg-secondary text-secondary-foreground"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                {label}
                {key === "drafts" && draftCount > 0 && (
                  <span className="tabular ml-1 text-[0.6875rem]">{draftCount}</span>
                )}
              </button>
            ))}
          </div>
        )}

        {sections.map((section) => {
          const rows = visible.filter(
            (expense) => categoryKey(expense.category) === categoryKey(section),
          );
          // Under a filter, a section with nothing left in it is noise — and its
          // quick-add box would be an invitation to file something into a view
          // that is deliberately partial. With no filter every section stays,
          // because an empty one is where the first expense goes.
          if (filtered && rows.length === 0) return null;

          return (
            <CategorySection
              key={section}
              section={section}
              tripId={tripId}
              currency={currency}
              expenses={rows}
              members={members}
              viewerId={viewerId}
              isOrganizer={isOrganizer}
              activities={activities}
              filtered={filtered}
            />
          );
        })}

        {!filtered &&
          (inventing ? (
            <NewCategoryInput onDone={invent} />
          ) : (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="justify-self-start text-muted-foreground"
              onClick={() => setInventing(true)}
            >
              <Plus className="size-4" aria-hidden />
              New category
            </Button>
          ))}
      </div>

      <DragOverlay>
        {dragging && (
          <div
            // Also the specs' proof that a drag actually started. Without it a
            // press that never activated and a drop on nothing fail the same
            // silent way, fifteen seconds later, at the wrong assertion.
            data-testid="drag-overlay"
            className="rotate-1 cursor-grabbing rounded-lg border border-border bg-card px-3 py-2 text-sm font-medium opacity-95 shadow-lg"
          >
            {dragging.description}
          </div>
        )}
      </DragOverlay>
    </DndContext>
  );
}

/**
 * One category, with its own quick-add box.
 *
 * The box is per section rather than one at the top because where you are
 * typing is already an answer to which category this is — filing it afterwards
 * would be a second gesture for something the layout already said.
 *
 * **An empty section is one line, not a block.** Five starter categories always
 * render, so on a trip with nothing logged the old layout was five headers and
 * five stacked input boxes — roughly seven hundred pixels of chrome standing
 * between the page and its first expense, and still there on a real trip
 * wherever a category went unused. Putting the chip and the box on one row
 * costs an empty section about forty pixels instead. Nothing is hidden and no
 * gesture is added: the box a spec types into is exactly where it was, just
 * beside the label rather than under it.
 */
function CategorySection({
  section,
  tripId,
  expenses,
  members,
  activities,
  currency,
  viewerId,
  isOrganizer,
  filtered,
}: {
  section: string;
  tripId: string;
  expenses: ExpenseWithShares[];
  members: MemberWithProfile[];
  activities: { id: string; title: string }[];
  currency: string;
  viewerId: string;
  isOrganizer: boolean;
  /** The board is showing a subset, so this section is not the whole story. */
  filtered?: boolean;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: `${SECTION_PREFIX}${section}` });

  const subtotal = expenses.reduce((total, e) => total + (e.amount_cents ?? 0), 0);
  const drafts = expenses.filter((e) => !inLedger(e)).length;
  const empty = expenses.length === 0;

  const chip = (
    <span
      className={cn(
        "shrink-0 rounded-full px-2.5 py-0.5 text-xs font-semibold",
        categorySwatch(section),
      )}
    >
      {section}
    </span>
  );

  const quickAdd = (
    <QuickAddExpense
      tripId={tripId}
      currency={currency}
      category={categoryValue(section)}
      label={`Add an expense to ${section}`}
      placeholder={empty ? `Add something to ${section}…` : "Add another…"}
      compact={empty}
    />
  );

  return (
    <section
      ref={setNodeRef}
      data-testid="category-section"
      data-category={section}
      aria-label={section}
      className={cn(
        "rounded-xl border border-transparent p-2 transition-colors",
        empty ? "flex flex-wrap items-center gap-2" : "grid gap-2",
        isOver && "border-dashed border-primary/60 bg-primary/5",
      )}
    >
      {empty ? (
        <>
          {chip}
          <div className="min-w-40 flex-1">{quickAdd}</div>
        </>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2">
            {chip}
            <span className="tabular text-xs text-muted-foreground">
              {formatCents(subtotal, currency)}
              {drafts > 0 ? ` · ${drafts} to price` : ""}
            </span>
          </div>

          <ul className="grid gap-2" data-testid="expense-list">
            {expenses.map((expense) => (
              <ExpenseRow
                key={expense.id}
                tripId={tripId}
                expense={expense}
                members={members}
                activities={activities}
                currency={currency}
                viewerId={viewerId}
                // Matches what the action allows, so no control is shown that
                // would then be refused (UC-24). An unassigned draft belongs to
                // the group, which is the point of leaving it unassigned.
                canManage={
                  isOrganizer ||
                  expense.payer_id === viewerId ||
                  (expense.paid_from === "member" && expense.payer_id === null) ||
                  (expense.paid_from === "fund" && expense.created_by === viewerId)
                }
              />
            ))}
          </ul>

          {/* Not offered while the board is filtered: the section on screen is
              a subset, so "add another" would be filing into a partial view. */}
          {!filtered && quickAdd}
        </>
      )}
    </section>
  );
}

function NewCategoryInput({ onDone }: { onDone: (name: string) => void }) {
  const [name, setName] = useState("");

  return (
    <form
      className="flex items-center gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        onDone(name);
      }}
    >
      <Input
        autoFocus
        value={name}
        maxLength={40}
        onChange={(event) => setName(event.target.value)}
        onBlur={() => onDone(name)}
        placeholder="Diving gear"
        aria-label="New category name"
        className="h-9 max-w-56"
      />
      <Button type="submit" size="sm" variant="secondary">
        Add section
      </Button>
    </form>
  );
}

/**
 * Sections are the only drop targets, so this is simply "which section is the
 * pointer in" — none of the complication TimelineBoard needs, because nothing
 * here is ordered within a section and a card is never a target.
 *
 * closestCenter as the fallback: the keyboard sensor never has a pointer, and
 * pointerWithin has no answer for it at all.
 */
const preferSections: CollisionDetection = (args) => {
  const sections = args.droppableContainers.filter((c) =>
    String(c.id).startsWith(SECTION_PREFIX),
  );
  const hit =
    pointerWithin({ ...args, droppableContainers: sections })[0] ??
    closestCenter({ ...args, droppableContainers: sections })[0];
  return hit ? [hit] : [];
};

/**
 * What a screen reader hears. dnd-kit's defaults say "sortable item" and a
 * position number, which is useless when the thing being moved has a name and
 * the destination is a category.
 */
function announcementsFor(expenses: ExpenseWithShares[]): Announcements {
  const name = (id: string | number) =>
    expenses.find((e) => e.id === String(id))?.description ?? "expense";

  const where = (id: string | number | undefined) => {
    const raw = id === undefined ? "" : String(id);
    return raw.startsWith(SECTION_PREFIX) ? raw.slice(SECTION_PREFIX.length) : null;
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
        ? `${name(active.id)} filed under ${there}.`
        : `${name(active.id)} returned to where it was.`;
    },
    onDragCancel: ({ active }) => `Move cancelled. ${name(active.id)} stayed put.`,
  };
}
