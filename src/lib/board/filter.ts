import type { Place } from "./move";
import { type Priority, priorities } from "./schema";
import type { CardView, LaneView } from "./view";

// The board's filter: which cards the lanes show. It lives in the address, so
// a filtered board can be linked to, reloaded and gone back from. Each group
// is a parameter given once per value (`?tag=Design&tag=Kunde`), not a list
// with commas: a tag's name may hold a comma. Values in a group are any of;
// the groups together all of. The API has no filter: the cards are filtered
// here, from what the board already holds.

export const dueFilters = ["overdue", "week", "none"] as const;
export type DueFilter = (typeof dueFilters)[number];

export type BoardFilter = {
  /** Tag names, as written: a card with any of them. */
  tags: string[];
  /** "none": no priority. */
  priorities: (Priority | "none")[];
  /** As the board's head counts them: not done, due before today, or today to Sunday. */
  due: DueFilter[];
  /** User ids; "none": no assignee. */
  assignees: (number | "none")[];
};

export const noFilter: BoardFilter = {
  tags: [],
  priorities: [],
  due: [],
  assignees: [],
};

const param = {
  tags: "tag",
  priorities: "priority",
  due: "due",
  assignees: "assignee",
} as const satisfies Record<keyof BoardFilter, string>;

const priorityOrder = [...priorities].reverse(); // HIGH, MEDIUM, LOW

/** The values in the order of `order`, each once. */
function inOrder<T>(values: readonly T[], order: readonly T[]): T[] {
  return order.filter((one) => values.includes(one));
}

function priorityOf(value: string): Priority | "none" | null {
  if (value === "none") return "none";
  const upper = value.toUpperCase();
  return value === value.toLowerCase() &&
    (priorities as readonly string[]).includes(upper)
    ? (upper as Priority)
    : null;
}

function assigneeOf(value: string): number | "none" | null {
  if (value === "none") return "none";
  if (!/^[1-9]\d{0,15}$/.test(value)) return null;
  const id = Number(value);
  return Number.isSafeInteger(id) ? id : null;
}

/** The filter the address holds. What it cannot read is left out. */
export function filterOf(params: URLSearchParams): BoardFilter {
  const read = <T>(key: string, of: (value: string) => T | null): T[] => {
    const values: T[] = [];
    for (const value of params.getAll(key)) {
      const one = of(value);
      if (one !== null && !values.includes(one)) values.push(one);
    }
    return values;
  };
  return {
    tags: read(param.tags, (value) => (value.trim() ? value : null)),
    priorities: inOrder(read(param.priorities, priorityOf), [
      ...priorityOrder,
      "none",
    ]),
    due: inOrder(
      read(param.due, (value) =>
        (dueFilters as readonly string[]).includes(value)
          ? (value as DueFilter)
          : null,
      ),
      dueFilters,
    ),
    assignees: sortAssignees(read(param.assignees, assigneeOf)),
  };
}

/** Ids from low to high, then "none". */
function sortAssignees(values: (number | "none")[]): (number | "none")[] {
  const ids = values.filter((one) => one !== "none").sort((a, b) => a - b);
  return values.includes("none") ? [...ids, "none"] : ids;
}

/**
 * The query (without "?") with `filter` in place of the one it had. Every
 * other parameter (`task`) stays as it is. One filter is always written the
 * same way, so the address does not change when the filter does not.
 */
export function searchWithFilter(
  search: string | URLSearchParams,
  filter: BoardFilter,
): string {
  const params = new URLSearchParams(search);
  for (const key of Object.values(param)) params.delete(key);
  for (const name of filter.tags) params.append(param.tags, name);
  for (const one of inOrder(filter.priorities, [...priorityOrder, "none"])) {
    params.append(param.priorities, one.toLowerCase());
  }
  for (const one of inOrder(filter.due, dueFilters)) {
    params.append(param.due, one);
  }
  for (const one of sortAssignees(filter.assignees)) {
    params.append(param.assignees, String(one));
  }
  return params.toString();
}

export function isFiltering(filter: BoardFilter): boolean {
  return (
    filter.tags.length > 0 ||
    filter.priorities.length > 0 ||
    filter.due.length > 0 ||
    filter.assignees.length > 0
  );
}

/** Whether the card is one the filter shows. */
export function matches(card: CardView, filter: BoardFilter): boolean {
  if (
    filter.tags.length > 0 &&
    !card.tags.some(({ name }) => filter.tags.includes(name))
  ) {
    return false;
  }
  if (
    filter.priorities.length > 0 &&
    !filter.priorities.includes(card.priority ?? "none")
  ) {
    return false;
  }
  if (filter.due.length > 0) {
    // The state is settled on the server, from today in the board's time zone
    // (time-zone.ts): a done card is "done", never overdue or due.
    const state = card.due?.state;
    const due: DueFilter | null =
      state === undefined
        ? "none"
        : state === "overdue"
          ? "overdue"
          : state === "today" || state === "thisWeek"
            ? "week"
            : null;
    if (due === null || !filter.due.includes(due)) return false;
  }
  if (
    filter.assignees.length > 0 &&
    !filter.assignees.includes(card.assignee?.id ?? "none")
  ) {
    return false;
  }
  return true;
}

/**
 * The lanes with only the cards the filter shows. Every lane stays, empty or
 * not. With no filter, the very same lanes come back.
 */
export function filterLanes<L extends LaneView>(
  lanes: L[],
  filter: BoardFilter,
): L[] {
  if (!isFiltering(filter)) return lanes;
  return lanes.map((lane) => ({
    ...lane,
    cards: lane.cards.filter((card) => matches(card, filter)),
  }));
}

/**
 * Where a drop among the shown cards puts the card in the whole column, as the
 * API counts it (without the card that moves). `shown` is the lanes as the
 * drag had them, `to` the place there. The card goes before the shown card it
 * was dropped on; below the last shown card, right after that card; in a lane
 * that shows none, at the end. Without a filter the place stays the same.
 */
export function placeInColumn(
  lanes: readonly LaneView[],
  shown: readonly LaneView[],
  cardId: number,
  to: Place,
): Place {
  const others = (list: readonly LaneView[]) =>
    (list.find(({ statusId }) => statusId === to.statusId)?.cards ?? [])
      .map(({ id }) => id)
      .filter((id) => id !== cardId);
  const all = others(lanes);
  const visible = others(shown);
  let index: number;
  if (to.index < visible.length) {
    index = all.indexOf(visible[to.index]);
  } else if (visible.length > 0) {
    const last = all.indexOf(visible[visible.length - 1]);
    index = last === -1 ? -1 : last + 1;
  } else {
    index = all.length;
  }
  return { statusId: to.statusId, index: index === -1 ? all.length : index };
}

/**
 * What the filter offers: the board's tags, by name ignoring case, and the
 * people its cards are assigned to. A tag the address names that no card has
 * is kept, so it can be taken off.
 */
export function filterOptions(
  lanes: readonly LaneView[],
  filter: BoardFilter,
): { tags: string[]; assignees: { id: number; name: string }[] } {
  const tags = new Set<string>();
  const assignees = new Map<number, string>();
  for (const { cards } of lanes) {
    for (const card of cards) {
      for (const { name } of card.tags) tags.add(name);
      if (card.assignee) assignees.set(card.assignee.id, card.assignee.name);
    }
  }
  for (const name of filter.tags) tags.add(name);
  return {
    tags: [...tags].sort(
      (a, b) =>
        a.localeCompare(b, undefined, { sensitivity: "base" }) ||
        (a < b ? -1 : a > b ? 1 : 0),
    ),
    assignees: [...assignees]
      .map(([id, name]) => ({ id, name }))
      .sort((a, b) => a.id - b.id),
  };
}
