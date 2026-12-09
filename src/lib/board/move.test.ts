import { describe, expect, it } from "vitest";

import {
  cardKey,
  findCard,
  isAt,
  laneKey,
  moveCard,
  parseKey,
  targetOf,
} from "./move";

// Lane 1 holds cards 11, 12, 13; lane 2 holds 21, 22; lane 3 is empty.
const lanes = [
  { statusId: 1, cards: [{ id: 11 }, { id: 12 }, { id: 13 }] },
  { statusId: 2, cards: [{ id: 21 }, { id: 22 }] },
  { statusId: 3, cards: [] as { id: number }[] },
];

const ids = (board: typeof lanes) =>
  board.map(({ cards }) => cards.map(({ id }) => id));

const lane = (id: number) => ({ kind: "lane" as const, id });
const card = (id: number) => ({ kind: "card" as const, id });

describe("keys", () => {
  it("tells a lane from a card with the same number", () => {
    expect(parseKey(laneKey(12))).toEqual(lane(12));
    expect(parseKey(cardKey(12))).toEqual(card(12));
  });

  it("knows nothing else", () => {
    expect(parseKey("12")).toBeNull();
    expect(parseKey(12)).toBeNull();
    expect(parseKey("card:")).toBeNull();
    expect(parseKey("card:1x")).toBeNull();
  });
});

describe("findCard", () => {
  it("gives the lane and the index", () => {
    expect(findCard(lanes, 13)).toEqual({ statusId: 1, index: 2 });
    expect(findCard(lanes, 21)).toEqual({ statusId: 2, index: 0 });
  });

  it("is null for a card on no lane", () => {
    expect(findCard(lanes, 99)).toBeNull();
  });
});

describe("targetOf", () => {
  it("puts a card dropped on an empty lane at its top", () => {
    expect(targetOf(lanes, 11, lane(3), false)).toEqual({
      statusId: 3,
      index: 0,
    });
  });

  it("puts a card dropped on a lane at its end, counted without the card", () => {
    expect(targetOf(lanes, 11, lane(2), false)).toEqual({
      statusId: 2,
      index: 2,
    });
    expect(targetOf(lanes, 11, lane(1), false)).toEqual({
      statusId: 1,
      index: 2,
    });
  });

  it("puts a card dropped on the upper half of the first card first", () => {
    expect(targetOf(lanes, 13, card(11), false)).toEqual({
      statusId: 1,
      index: 0,
    });
    expect(targetOf(lanes, 11, card(21), false)).toEqual({
      statusId: 2,
      index: 0,
    });
  });

  it("puts a card dropped on the lower half of the last card last", () => {
    expect(targetOf(lanes, 11, card(13), true)).toEqual({
      statusId: 1,
      index: 2,
    });
    expect(targetOf(lanes, 11, card(22), true)).toEqual({
      statusId: 2,
      index: 2,
    });
  });

  it("puts a card from another lane between two cards", () => {
    expect(targetOf(lanes, 12, card(22), false)).toEqual({
      statusId: 2,
      index: 1,
    });
    expect(targetOf(lanes, 12, card(21), true)).toEqual({
      statusId: 2,
      index: 1,
    });
  });

  it("leaves a card dropped on itself where it is", () => {
    expect(targetOf(lanes, 12, card(12), true)).toEqual({
      statusId: 1,
      index: 1,
    });
  });

  it("is null over what is not on the board", () => {
    expect(targetOf(lanes, 11, lane(9), false)).toBeNull();
    expect(targetOf(lanes, 11, card(99), false)).toBeNull();
  });
});

describe("moveCard", () => {
  it("moves a card to an empty lane", () => {
    expect(ids(moveCard(lanes, 12, { statusId: 3, index: 0 }))).toEqual([
      [11, 13],
      [21, 22],
      [12],
    ]);
  });

  it("moves a card first in its own lane", () => {
    expect(ids(moveCard(lanes, 13, { statusId: 1, index: 0 }))).toEqual([
      [13, 11, 12],
      [21, 22],
      [],
    ]);
  });

  it("moves a card last in its own lane", () => {
    expect(ids(moveCard(lanes, 11, { statusId: 1, index: 2 }))).toEqual([
      [12, 13, 11],
      [21, 22],
      [],
    ]);
  });

  it("moves a card between two cards of another lane", () => {
    expect(ids(moveCard(lanes, 12, { statusId: 2, index: 1 }))).toEqual([
      [11, 13],
      [21, 12, 22],
      [],
    ]);
  });

  it("moves a card first and last in another lane", () => {
    expect(ids(moveCard(lanes, 22, { statusId: 1, index: 0 }))[0]).toEqual([
      22, 11, 12, 13,
    ]);
    expect(ids(moveCard(lanes, 22, { statusId: 1, index: 3 }))[0]).toEqual([
      11, 12, 13, 22,
    ]);
  });

  it("puts a card last for an index past the end", () => {
    expect(ids(moveCard(lanes, 11, { statusId: 2, index: 9 }))[1]).toEqual([
      21, 22, 11,
    ]);
  });

  it("keeps the lanes it was given, and the lanes it did not touch", () => {
    const before = structuredClone(lanes);
    const after = moveCard(lanes, 11, { statusId: 2, index: 0 });
    expect(lanes).toEqual(before);
    expect(after[2]).toBe(lanes[2]);
  });

  it("changes nothing for a card or a lane that is not there", () => {
    expect(ids(moveCard(lanes, 99, { statusId: 2, index: 0 }))).toEqual(
      ids(lanes),
    );
    expect(ids(moveCard(lanes, 11, { statusId: 9, index: 0 }))).toEqual(
      ids(lanes),
    );
  });

  it("agrees with targetOf: the card ends up where the drop said", () => {
    const to = targetOf(lanes, 12, card(21), true)!;
    expect(isAt(moveCard(lanes, 12, to), 12, to)).toBe(true);
    expect(isAt(lanes, 12, to)).toBe(false);
  });
});
