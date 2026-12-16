import { type CalendarDay, dueState } from "@/lib/date/calendar";

import type { Board, Column } from "./schema";

/**
 * The lanes a board shows, in the design's order, and the tone each one takes.
 * The cancelled and the deleted have no lane: they are not work on the board.
 */
export const shownStatuses = [
  { code: "CREATED", tone: "created" },
  { code: "IN_PROGRESS", tone: "progress" },
  { code: "PENDING", tone: "pending" },
  { code: "ON_HOLD", tone: "hold" },
  { code: "COMPLETED", tone: "done" },
] as const;

export type LaneCode = (typeof shownStatuses)[number]["code"];
export type LaneTone = (typeof shownStatuses)[number]["tone"];
export type Lane = Column & { code: LaneCode; tone: LaneTone };

/** The board's columns as lanes, in the order they are shown. */
export function lanesOf(board: Pick<Board, "columns">): Lane[] {
  return shownStatuses.flatMap(({ code, tone }) => {
    const column = board.columns.find((one) => one.code === code);
    return column ? [{ ...column, code, tone }] : [];
  });
}

export type BoardFacts = {
  /** Cards in the lanes. */
  tasks: number;
  /** Not done, and due before today. */
  overdue: number;
  /** Not done, and due from today to Sunday. */
  dueThisWeek: number;
};

export function boardFacts(
  board: Pick<Board, "columns">,
  today: CalendarDay,
): BoardFacts {
  const facts: BoardFacts = { tasks: 0, overdue: 0, dueThisWeek: 0 };
  for (const lane of lanesOf(board)) {
    facts.tasks += lane.cards.length;
    if (lane.code === "COMPLETED") continue;
    for (const { dueDate } of lane.cards) {
      if (!dueDate) continue;
      const state = dueState(dueDate, today);
      if (state === "overdue") facts.overdue += 1;
      else if (state !== "later") facts.dueThisWeek += 1;
    }
  }
  return facts;
}

/** The design's eight tag colours. */
export const tagTones = [
  "blue",
  "teal",
  "green",
  "amber",
  "red",
  "pink",
  "violet",
  "grey",
] as const;

export type TagTone = (typeof tagTones)[number];

/**
 * A tag's colour: the one the user chose (`color` from the API), or, when they
 * chose none, one from the name, so that the same name gets the same colour on
 * every board and every visit (FNV-1a).
 */
export function tagTone(name: string, color?: TagTone | null): TagTone {
  if (color) return color;
  let hash = 0x811c9dc5;
  for (const char of name.trim().toLocaleLowerCase("nb")) {
    hash ^= char.codePointAt(0)!;
    hash = Math.imul(hash, 0x01000193);
  }
  return tagTones[(hash >>> 0) % tagTones.length];
}
