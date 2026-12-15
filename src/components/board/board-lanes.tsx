"use client";

import {
  type Active,
  type Announcements,
  closestCenter,
  type CollisionDetection,
  DndContext,
  type DragEndEvent,
  type DragOverEvent,
  KeyboardSensor,
  MeasuringStrategy,
  MouseSensor,
  type Over,
  TouchSensor,
  useDroppable,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import {
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { CircleAlert, Inbox, RefreshCw } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { unstable_rethrow } from "next/navigation";
import { cn } from "cn";
import {
  useCallback,
  useId,
  useMemo,
  useOptimistic,
  useLayoutEffect,
  useRef,
  useState,
  useTransition,
} from "react";

import {
  cardKey,
  type DragKey,
  findCard,
  isAt,
  laneKey,
  moveCard,
  parseKey,
  type Place,
  targetOf,
} from "@/lib/board/move";
import { filterLanes, isFiltering, placeInColumn } from "@/lib/board/filter";
import type { CardView, LaneView } from "@/lib/board/view";
import { useTaskPanel } from "@/components/task/task-panel";
import { moveCardAction, type MoveResult } from "@/server/boards/actions";

import { AddTask } from "./add-task";
import { BoardCard } from "./board-card";
import { BoardFilterBar, useBoardFilter } from "./board-filter";
import { StatusIcon } from "./status-icon";

function SortableCard({
  card,
  done,
  disabled,
}: {
  card: CardView;
  done: boolean;
  disabled: boolean;
}) {
  const t = useTranslations("Board.drag");
  const { openTask } = useTaskPanel();
  const {
    active,
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({
    id: cardKey(card.id),
    disabled,
    attributes: { roleDescription: t("roleDescription") },
  });

  return (
    <li>
      <div
        ref={setNodeRef}
        {...attributes}
        {...listeners}
        // A click opens the task. One at the end of a drag does not come here:
        // dnd-kit stops it.
        onClick={() => openTask(card.id)}
        // Enter opens the task; Space picks the card up (the keyboard sensor
        // starts on Space only). While a card is held, Enter drops it.
        onKeyDown={(event) => {
          listeners?.onKeyDown?.(event);
          if (
            event.key !== "Enter" ||
            event.defaultPrevented ||
            event.repeat ||
            active !== null
          ) {
            return;
          }
          event.preventDefault();
          openTask(card.id);
        }}
        // While a move is on its way, the next one waits: it needs the board's
        // version after this one.
        aria-disabled={disabled}
        // Named by the card's title (BoardCard's heading).
        aria-labelledby={`card-${card.id}-title`}
        data-card-id={card.id}
        style={{
          transform: CSS.Translate.toString(transform),
          transition,
        }}
        className={cn(
          "relative touch-manipulation rounded-[10px] outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
          disabled ? "cursor-progress" : "cursor-grab",
          isDragging &&
            "z-10 cursor-grabbing opacity-90 shadow-lg [&>article]:ring-2 [&>article]:ring-ring/40",
        )}
      >
        <BoardCard card={card} done={done} />
      </div>
    </li>
  );
}

function Lane({
  boardId,
  lane,
  disabled,
  filtered,
}: {
  boardId: string;
  lane: LaneView;
  disabled: boolean;
  /** Whether a filter hides some of the lane's cards, or may. */
  filtered: boolean;
}) {
  const t = useTranslations("Board");
  const headingId = `lane-${lane.statusId}`;
  const count = lane.cards.length;
  // The whole lane takes a drop: on its head, its empty box or below its last
  // card, the card goes last.
  const { setNodeRef, isOver } = useDroppable({ id: laneKey(lane.statusId) });
  const keys = useMemo(
    () => lane.cards.map(({ id }) => cardKey(id)),
    [lane.cards],
  );

  return (
    <section
      ref={setNodeRef}
      aria-labelledby={headingId}
      data-lane={lane.code}
      className={cn(
        "flex min-h-0 flex-col rounded-[14px] border border-lane-border bg-lane transition-colors",
        isOver && "border-ring/50",
      )}
    >
      <div className="flex h-12 flex-none items-center gap-2 pr-2 pl-3.5">
        <StatusIcon tone={lane.tone} />
        <h2 id={headingId} className="text-sm font-semibold whitespace-nowrap">
          {t(`status.${lane.code}`)}
        </h2>
        <span
          aria-hidden="true"
          className="inline-flex h-5 min-w-[22px] items-center justify-center rounded-full bg-card px-1.5 text-xs font-semibold text-muted-foreground tabular-nums shadow-[inset_0_0_0_1px_var(--card-border)]"
        >
          {count}
        </span>
        <span className="sr-only">{t("cardCount", { count })}</span>
      </div>
      <SortableContext items={keys} strategy={verticalListSortingStrategy}>
        {count > 0 ? (
          <ol className="flex flex-col gap-2 px-2 pt-0.5 pb-2">
            {lane.cards.map((card) => (
              <SortableCard
                key={card.id}
                card={card}
                done={lane.code === "COMPLETED"}
                disabled={disabled}
              />
            ))}
          </ol>
        ) : (
          <div className="mx-2 mt-0.5 mb-2 flex min-h-[180px] flex-1 flex-col items-center justify-center gap-2.5 rounded-[10px] border-[1.5px] border-dashed border-lane-border px-4 py-5 text-center">
            <span className="flex size-9 items-center justify-center rounded-[10px] bg-muted text-muted-foreground">
              <Inbox aria-hidden="true" className="size-4" />
            </span>
            <p className="max-w-[190px] text-[13px]/[18px] text-muted-foreground">
              {filtered ? t("filter.emptyLane") : t(`empty.${lane.code}`)}
            </p>
          </div>
        )}
      </SortableContext>
      <AddTask
        boardId={boardId}
        statusId={lane.statusId}
        laneName={t(`status.${lane.code}`)}
      />
    </section>
  );
}

/** True when the dragged card's middle is below the middle of what it is over. */
function isBelow({ active, over }: { active: Active; over: Over | null }) {
  const dragged = active.rect.current.translated;
  if (!dragged || !over) return false;
  return (
    dragged.top + dragged.height / 2 > over.rect.top + over.rect.height / 2
  );
}

type Notice = "changed" | "failed";

/**
 * The table the lanes stand on, where the cards are moved. It scrolls sideways
 * when the lanes do not fit. It is `relative` so that the screen-reader texts
 * in it (absolute) are held inside it: placed against the page, they made a
 * phone's page scroll sideways.
 *
 * A drop shows the card in its new place at once and asks the server to move
 * it. The server has the page read the board again, and that board is what the
 * lanes show next: when the move failed, the card is back where it was.
 *
 * While a filter is on, the cards it hides are left out of the lanes and the
 * drag alike, and a drop is placed in the whole column: before the shown card
 * it lands on, or right after the last shown one (filter.ts, placeInColumn).
 */
export function BoardLanes({
  boardId,
  version,
  lanes,
}: {
  boardId: string;
  version: number;
  lanes: LaneView[];
}) {
  const t = useTranslations("Board");
  const locale = useLocale();
  const contextId = useId();
  // Every card, as the server sent them or as a move has them until it answers.
  const [shownLanes, showLanes] = useOptimistic(lanes);
  const [filter, setFilter] = useBoardFilter();
  const filtering = isFiltering(filter);
  // The cards the filter lets through: what the lanes show and the drag moves.
  const visibleLanes = useMemo(
    () => filterLanes(shownLanes, filter),
    [shownLanes, filter],
  );
  // The lanes while a card is held: a card moved over another lane is in that
  // lane, so that the lane makes room for it.
  const [heldLanes, holdLanes] = useState<LaneView[] | null>(null);
  const [pending, startMove] = useTransition();
  const [notice, setNotice] = useState<Notice | null>(null);
  const current = heldLanes ?? visibleLanes;
  // For the drag's own callbacks, which run outside of a render.
  const currentRef = useRef(current);
  useLayoutEffect(() => {
    currentRef.current = current;
  });
  // A card that did not move after all is drawn again in its old lane, as a
  // new element: the focus it had from the keyboard goes back to it.
  const refocus = useRef<number | null>(null);
  useLayoutEffect(() => {
    const cardId = refocus.current;
    if (cardId === null || pending) return;
    refocus.current = null;
    const lost =
      !document.activeElement ||
      document.activeElement === document.body ||
      !document.activeElement.isConnected;
    const node = document.querySelector(`[data-card-id="${cardId}"]`);
    if (lost && node instanceof HTMLElement) node.focus();
  });

  const sensors = useSensors(
    // A click is not a drag: the pointer has to move first.
    useSensor(MouseSensor, { activationConstraint: { distance: 5 } }),
    // A finger that swipes scrolls the board; one that rests picks the card up.
    useSensor(TouchSensor, {
      activationConstraint: { delay: 200, tolerance: 6 },
    }),
    // Space picks a card up. Enter is left to open it; Space, Enter or Tab
    // still drop it.
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
      keyboardCodes: {
        start: ["Space"],
        cancel: ["Escape"],
        end: ["Space", "Enter", "Tab"],
      },
    }),
  );

  // The lanes are columns: the lane is the one the pointer is in from left to
  // right (or the nearest, over a gap), however short the lane is. In it, the
  // card nearest the held card counts, so that a card can go between two
  // others. From the keyboard, where there is no pointer, the held card's
  // middle stands in for it.
  const collisionDetection: CollisionDetection = useCallback((args) => {
    const { collisionRect, droppableContainers, droppableRects } = args;
    const x =
      args.pointerCoordinates?.x ??
      collisionRect.left + collisionRect.width / 2;
    let lane: (typeof droppableContainers)[number] | null = null;
    let distance = Number.POSITIVE_INFINITY;
    for (const container of droppableContainers) {
      const rect = droppableRects.get(container.id);
      if (!rect || parseKey(container.id)?.kind !== "lane") continue;
      const away = Math.max(rect.left - x, 0, x - rect.right);
      if (away < distance) [lane, distance] = [container, away];
    }
    if (!lane) return [];

    const statusId = parseKey(lane.id)!.id;
    const cards = new Set(
      (
        currentRef.current.find((one) => one.statusId === statusId)?.cards ?? []
      ).map(({ id }) => cardKey(id)),
    );
    if (cards.size > 0) {
      const nearest = closestCenter({
        ...args,
        droppableContainers: droppableContainers.filter(({ id }) =>
          cards.has(String(id)),
        ),
      });
      if (nearest.length > 0) return nearest.slice(0, 1);
    }
    return [{ id: lane.id, data: { droppableContainer: lane, value: 0 } }];
  }, []);

  /**
   * The held card's place, as it is said: where a drop over `over` would put
   * it. The callbacks run before the lanes have been drawn again, so the place
   * is worked out from what the card is over, not read from the lanes.
   */
  function spokenPlace(
    lanesNow: LaneView[],
    active: Active,
    over: Over | null,
  ) {
    const held = parseKey(active.id);
    if (!held || held.kind !== "card") return null;
    const from = findCard(lanesNow, held.id);
    if (!from) return null;
    const card = lanesNow.find(({ statusId }) => statusId === from.statusId)!
      .cards[from.index];
    const overKey = over ? parseKey(over.id) : null;
    const to =
      (overKey && placeFor(lanesNow, held.id, overKey, { active, over })) ??
      from;
    const lane = lanesNow.find(({ statusId }) => statusId === to.statusId)!;
    return {
      title: card.title,
      lane: t(`status.${lane.code}`),
      place: to.index + 1,
      count: lane.cards.filter(({ id }) => id !== held.id).length + 1,
    };
  }

  // Whether the held card has been over anything but its own place.
  const heldOverOther = useRef(false);

  // Said by a screen reader while a card is moved, in the page's language.
  const announcements: Announcements = {
    onDragStart: ({ active }) => {
      heldOverOther.current = false;
      const at = spokenPlace(currentRef.current, active, null);
      return at ? t("drag.picked", at) : undefined;
    },
    onDragOver: ({ active, over }) => {
      // A card that is picked up is over itself: "picked up" says it all.
      if (over?.id === active.id && !heldOverOther.current) return undefined;
      heldOverOther.current = true;
      const at = over ? spokenPlace(currentRef.current, active, over) : null;
      return at ? t("drag.over", at) : undefined;
    },
    onDragEnd: ({ active, over }) => {
      const at = over ? spokenPlace(currentRef.current, active, over) : null;
      return at ? t("drag.dropped", at) : undefined;
    },
    onDragCancel: ({ active }) => {
      // Back where it was before it was picked up.
      const at = spokenPlace(filterLanes(lanes, filter), active, null);
      return at ? t("drag.cancelled", at) : undefined;
    },
  };

  /** The place a drop over `over` gives the held card, in `lanesNow`. */
  function placeFor(
    lanesNow: LaneView[],
    cardId: number,
    over: DragKey,
    event: { active: Active; over: Over | null },
  ): Place | null {
    const from = findCard(lanesNow, cardId);
    const overAt = over.kind === "card" ? findCard(lanesNow, over.id) : null;
    // In its own lane the card takes the place of the one it is over, as the
    // lane's sorting shows it: below that card when it came from above.
    const below =
      from && overAt && overAt.statusId === from.statusId
        ? overAt.index > from.index
        : isBelow(event);
    return targetOf(lanesNow, cardId, over, below);
  }

  function onDragStart() {
    setNotice(null);
    holdLanes(visibleLanes);
  }

  // Into another lane while held. Within a lane, the lane's sorting moves the
  // cards aside and nothing changes until the drop.
  function onDragOver(event: DragOverEvent) {
    const active = parseKey(event.active.id);
    const over = event.over ? parseKey(event.over.id) : null;
    if (!active || !over || active.kind !== "card") return;
    // From the lanes as they are by now: two of these can come before a render.
    holdLanes((held) => {
      const lanesNow = held ?? visibleLanes;
      const from = findCard(lanesNow, active.id);
      const overLane =
        over.kind === "lane" ? over.id : findCard(lanesNow, over.id)?.statusId;
      if (!from || overLane === undefined || overLane === from.statusId) {
        return held;
      }
      const to = placeFor(lanesNow, active.id, over, event);
      return to ? moveCard(lanesNow, active.id, to) : held;
    });
  }

  function onDragCancel() {
    holdLanes(null);
  }

  function onDragEnd(event: DragEndEvent) {
    const active = parseKey(event.active.id);
    const over = event.over ? parseKey(event.over.id) : null;
    const lanesNow = heldLanes ?? visibleLanes;
    if (!active || !over || active.kind !== "card") return holdLanes(null);
    const shownTo = placeFor(lanesNow, active.id, over, event);
    if (!shownTo || isAt(visibleLanes, active.id, shownTo)) {
      return holdLanes(null);
    }
    // The place among every card of the column, as the API counts it: the
    // same as the shown place when nothing is filtered.
    const to = placeInColumn(shownLanes, lanesNow, active.id, shownTo);
    const moved = moveCard(shownLanes, active.id, to);
    // Shown at once and until the board comes back from the server.
    holdLanes(filterLanes(moved, filter));
    startMove(async () => {
      showLanes(moved);
      holdLanes(null);
      let status: MoveResult["status"];
      try {
        ({ status } = await moveCardAction(
          { boardId, cardId: active.id, ...to, version },
          locale,
        ));
      } catch (error) {
        // A redirect (to sign-in) goes on. Anything else, such as no network
        // or a server that no longer knows the action, is a failed move.
        unstable_rethrow(error);
        console.error("Moving a card failed.", error);
        status = "failed";
      }
      if (status !== "moved") {
        setNotice(status);
        refocus.current = active.id;
      }
    });
  }

  const count = (list: LaneView[]) =>
    list.reduce((sum, { cards }) => sum + cards.length, 0);

  return (
    <>
      <BoardFilterBar
        lanes={shownLanes}
        filter={filter}
        onChange={setFilter}
        shown={count(visibleLanes)}
        total={count(shownLanes)}
      />
      <div className="relative mx-2 mb-4 flex flex-1 flex-col gap-3 overflow-x-auto rounded-[18px] bg-table p-2 md:mx-4 md:p-4">
        {notice === "failed" && (
          <div
            role="alert"
            className="sticky left-0 flex items-start gap-2 rounded-[10px] border border-destructive/45 bg-card px-3.5 py-2.5 text-[13px] text-destructive"
          >
            <CircleAlert
              aria-hidden="true"
              className="mt-0.5 size-4 flex-none"
            />
            <p>{t("drag.failed")}</p>
          </div>
        )}
        <div role="status" className="sticky left-0 empty:hidden">
          {notice === "changed" && (
            <p className="flex items-start gap-2 rounded-[10px] border border-lane-border bg-card px-3.5 py-2.5 text-[13px] text-foreground">
              <RefreshCw
                aria-hidden="true"
                className="mt-0.5 size-4 flex-none text-muted-foreground"
              />
              {t("drag.changed")}
            </p>
          )}
        </div>
        <DndContext
          id={contextId}
          sensors={sensors}
          collisionDetection={collisionDetection}
          measuring={{ droppable: { strategy: MeasuringStrategy.Always } }}
          accessibility={{
            announcements,
            screenReaderInstructions: { draggable: t("drag.instructions") },
          }}
          onDragStart={onDragStart}
          onDragOver={onDragOver}
          onDragEnd={onDragEnd}
          onDragCancel={onDragCancel}
        >
          <div
            aria-busy={pending}
            className="grid min-h-full flex-1 auto-cols-[minmax(16rem,1fr)] grid-flow-col items-start gap-3 md:auto-cols-[minmax(200px,1fr)]"
          >
            {current.map((lane) => (
              <Lane
                key={lane.statusId}
                boardId={boardId}
                lane={lane}
                disabled={pending}
                filtered={filtering}
              />
            ))}
          </div>
        </DndContext>
      </div>
    </>
  );
}
