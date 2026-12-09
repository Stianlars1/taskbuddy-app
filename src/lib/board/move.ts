/**
 * Moving a card on the board, without the drag: where a card is, where a drop
 * puts it, and the lanes after the move. The API takes a place as a status and
 * an index in that column counted without the card that moves, so every index
 * here is counted that way too.
 */

export type Place = { statusId: number; index: number };

type LaneLike<CardT extends { id: number }> = {
  statusId: number;
  cards: CardT[];
};

// What the drag knows a lane or a card by. A lane and a card can share a
// number (a status id and a card id), so each kind has its own prefix.
export const cardKey = (cardId: number) => `card:${cardId}`;
export const laneKey = (statusId: number) => `lane:${statusId}`;

export type DragKey = { kind: "card" | "lane"; id: number };

export function parseKey(key: string | number): DragKey | null {
  const match = /^(card|lane):(\d+)$/.exec(String(key));
  return match
    ? { kind: match[1] as DragKey["kind"], id: Number(match[2]) }
    : null;
}

/** Where the card is now, or null when it is on no lane. */
export function findCard<CardT extends { id: number }>(
  lanes: readonly LaneLike<CardT>[],
  cardId: number,
): Place | null {
  for (const lane of lanes) {
    const index = lane.cards.findIndex(({ id }) => id === cardId);
    if (index !== -1) return { statusId: lane.statusId, index };
  }
  return null;
}

/**
 * Where the card goes when it is dropped over `over`: a lane (its end, which
 * for an empty lane is the top) or a card (that card's place, or the one after
 * it when the card is dropped on its lower half). Null when `over` is neither.
 */
export function targetOf<CardT extends { id: number }>(
  lanes: readonly LaneLike<CardT>[],
  cardId: number,
  over: DragKey,
  below: boolean,
): Place | null {
  if (over.kind === "lane") {
    const lane = lanes.find(({ statusId }) => statusId === over.id);
    if (!lane) return null;
    const others = lane.cards.filter(({ id }) => id !== cardId);
    return { statusId: lane.statusId, index: others.length };
  }
  if (over.id === cardId) return findCard(lanes, cardId);
  for (const lane of lanes) {
    const others = lane.cards.filter(({ id }) => id !== cardId);
    const index = others.findIndex(({ id }) => id === over.id);
    if (index !== -1) {
      return { statusId: lane.statusId, index: below ? index + 1 : index };
    }
  }
  return null;
}

/**
 * The lanes with the card at `to`. The lanes given are not changed. An index
 * past the end puts the card last. When the card or the lane is not there,
 * the lanes come back as they were.
 */
export function moveCard<
  CardT extends { id: number },
  L extends LaneLike<CardT>,
>(lanes: readonly L[], cardId: number, to: Place): L[] {
  const from = findCard(lanes, cardId);
  const target = lanes.find(({ statusId }) => statusId === to.statusId);
  if (!from || !target) return [...lanes];
  const card = lanes.find(({ statusId }) => statusId === from.statusId)!.cards[
    from.index
  ];

  return lanes.map((lane) => {
    const cards = lane.cards.filter(({ id }) => id !== cardId);
    if (lane.statusId !== to.statusId) {
      return cards.length === lane.cards.length ? lane : { ...lane, cards };
    }
    const index = Math.max(0, Math.min(to.index, cards.length));
    cards.splice(index, 0, card);
    return { ...lane, cards };
  });
}

/** True when the card is at `place` already. */
export function isAt<CardT extends { id: number }>(
  lanes: readonly LaneLike<CardT>[],
  cardId: number,
  place: Place,
): boolean {
  const now = findCard(lanes, cardId);
  return now?.statusId === place.statusId && now.index === place.index;
}
