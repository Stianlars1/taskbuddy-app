import {
  type CalendarDay,
  type DueState,
  dueState,
  formatDay,
} from "@/lib/date/calendar";

import {
  type Lane,
  type LaneCode,
  lanesOf,
  type TagTone,
  tagTone,
} from "./columns";
import type { Board, Card } from "./schema";

/**
 * A card as the board shows it. What depends on today, the language or the
 * ICU data (the due date's text, the tag's colour) is settled on the server, so
 * the browser renders exactly what the server did.
 */
export type CardView = Omit<Card, "tags" | "dueDate"> & {
  tags: { id: number; name: string; tone: TagTone }[];
  due: { day: CalendarDay; label: string; state: DueState | "done" } | null;
};

export type LaneView = Pick<Lane, "statusId" | "code" | "tone"> & {
  cards: CardView[];
};

/** A done card is never late, whatever its due date. */
function cardView(
  card: Card,
  code: LaneCode,
  today: CalendarDay,
  locale: string,
): CardView {
  const { tags, dueDate, ...rest } = card;
  return {
    ...rest,
    tags: tags.map(({ id, name, color }) => ({
      id,
      name,
      tone: tagTone(name, color),
    })),
    due: dueDate
      ? {
          day: dueDate,
          label: formatDay(dueDate, locale, today),
          state: code === "COMPLETED" ? "done" : dueState(dueDate, today),
        }
      : null,
  };
}

export function laneViews(
  board: Pick<Board, "columns">,
  today: CalendarDay,
  locale: string,
): LaneView[] {
  // The API's own name of a status is in English: the lane's name comes from
  // the messages, by its code.
  return lanesOf(board).map(({ statusId, code, tone, cards }) => ({
    statusId,
    code,
    tone,
    cards: cards.map((card) => cardView(card, code, today, locale)),
  }));
}
