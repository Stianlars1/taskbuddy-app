import { describe, expect, it } from "vitest";

import {
  type BoardFilter,
  filterLanes,
  filterOf,
  filterOptions,
  isFiltering,
  matches,
  noFilter,
  placeInColumn,
  searchWithFilter,
} from "./filter";
import type { CardView, LaneView } from "./view";

const card = (id: number, parts: Partial<CardView> = {}): CardView => ({
  id,
  title: `Card ${id}`,
  priority: null,
  due: null,
  tags: [],
  commentCount: 0,
  attachmentCount: 0,
  checklist: { done: 0, total: 0 },
  assignee: null,
  ...parts,
});

const tag = (name: string) => ({
  id: name.length,
  name,
  tone: "blue" as const,
});
const due = (state: NonNullable<CardView["due"]>["state"]) => ({
  day: "2026-12-15",
  label: "15. des",
  state,
});
const me = { id: 7, initials: "SL", name: "Stian Larsen" };

const filter = (parts: Partial<BoardFilter>): BoardFilter => ({
  ...noFilter,
  ...parts,
});

describe("filterOf and searchWithFilter", () => {
  it("reads repeated parameters, and a tag with a comma in it", () => {
    const parsed = filterOf(
      new URLSearchParams(
        "tag=Design&tag=a%2Cb&priority=high&priority=none&due=overdue&due=week&assignee=7&assignee=none&task=12",
      ),
    );
    expect(parsed).toEqual({
      tags: ["Design", "a,b"],
      priorities: ["HIGH", "none"],
      due: ["overdue", "week"],
      assignees: [7, "none"],
    });
  });

  it("drops values it does not know, empty tags and repeats", () => {
    expect(
      filterOf(
        new URLSearchParams(
          "tag=&tag=%20&tag=X&tag=X&priority=URGENT&priority=low&priority=low&due=soon&assignee=0&assignee=abc&assignee=1e3&assignee=99999999999999999",
        ),
      ),
    ).toEqual(filter({ tags: ["X"], priorities: ["LOW"] }));
  });

  it("is the empty filter for an address without one", () => {
    expect(filterOf(new URLSearchParams("task=3"))).toEqual(noFilter);
    expect(isFiltering(noFilter)).toBe(false);
    expect(isFiltering(filter({ due: ["none"] }))).toBe(true);
  });

  it("writes the filter, keeping the other parameters, in one order", () => {
    const written = searchWithFilter(
      "task=12&tag=Old&due=none",
      filter({
        tags: ["a,b", "Design"],
        priorities: ["none", "HIGH"],
        due: ["week", "overdue"],
        assignees: ["none", 7],
      }),
    );
    expect(written).toBe(
      "task=12&tag=a%2Cb&tag=Design&priority=high&priority=none&due=overdue&due=week&assignee=7&assignee=none",
    );
    expect(searchWithFilter("task=12&tag=Old", noFilter)).toBe("task=12");
    expect(searchWithFilter("", noFilter)).toBe("");
  });

  it("gives back the same filter after a round trip", () => {
    const filters: BoardFilter[] = [
      noFilter,
      filter({ tags: ["Æøå", "a&b=c", "100%", "a,b"] }),
      filter({ priorities: ["HIGH", "MEDIUM", "LOW", "none"] }),
      filter({ due: ["overdue", "week", "none"] }),
      filter({ assignees: [1, 7, "none"] }),
    ];
    for (const one of filters) {
      expect(filterOf(new URLSearchParams(searchWithFilter("", one)))).toEqual(
        one,
      );
    }
  });
});

describe("matches", () => {
  const design = card(1, {
    priority: "HIGH",
    tags: [tag("Design"), tag("Kunde")],
    due: due("overdue"),
    assignee: me,
  });
  const plain = card(2);

  it("lets every card through with no filter", () => {
    expect(matches(design, noFilter)).toBe(true);
    expect(matches(plain, noFilter)).toBe(true);
  });

  it("takes any of the tags, by the exact name", () => {
    expect(matches(design, filter({ tags: ["Kunde", "Other"] }))).toBe(true);
    expect(matches(design, filter({ tags: ["design"] }))).toBe(false);
    expect(matches(plain, filter({ tags: ["Design"] }))).toBe(false);
  });

  it("takes a priority, or none", () => {
    expect(matches(design, filter({ priorities: ["HIGH"] }))).toBe(true);
    expect(matches(design, filter({ priorities: ["LOW", "none"] }))).toBe(
      false,
    );
    expect(matches(plain, filter({ priorities: ["none"] }))).toBe(true);
  });

  it("counts overdue and this week as the board's head does: not done", () => {
    const at = (state: NonNullable<CardView["due"]>["state"]) =>
      card(3, { due: due(state) });
    const overdue = filter({ due: ["overdue"] });
    const week = filter({ due: ["week"] });
    expect(matches(at("overdue"), overdue)).toBe(true);
    expect(matches(at("done"), overdue)).toBe(false);
    expect(matches(at("today"), week)).toBe(true);
    expect(matches(at("thisWeek"), week)).toBe(true);
    expect(matches(at("later"), week)).toBe(false);
    expect(matches(at("done"), week)).toBe(false);
    expect(matches(at("overdue"), week)).toBe(false);
    expect(matches(plain, filter({ due: ["none"] }))).toBe(true);
    expect(matches(at("later"), filter({ due: ["none"] }))).toBe(false);
  });

  it("takes an assignee by id, or none", () => {
    expect(matches(design, filter({ assignees: [7] }))).toBe(true);
    expect(matches(design, filter({ assignees: [8, "none"] }))).toBe(false);
    expect(matches(plain, filter({ assignees: ["none"] }))).toBe(true);
  });

  it("needs every group to match", () => {
    expect(
      matches(design, filter({ tags: ["Design"], priorities: ["HIGH"] })),
    ).toBe(true);
    expect(
      matches(design, filter({ tags: ["Design"], priorities: ["LOW"] })),
    ).toBe(false);
  });
});

const lanes: LaneView[] = [
  {
    statusId: 1,
    code: "CREATED",
    tone: "created",
    cards: [
      card(11, { priority: "HIGH" }),
      card(12),
      card(13, { priority: "HIGH" }),
      card(14),
    ],
  },
  { statusId: 2, code: "IN_PROGRESS", tone: "progress", cards: [card(21)] },
  { statusId: 3, code: "COMPLETED", tone: "done", cards: [] },
];

describe("filterLanes", () => {
  it("gives back the same lanes when nothing is filtered", () => {
    expect(filterLanes(lanes, noFilter)).toBe(lanes);
  });

  it("keeps every lane, with only the cards that match", () => {
    const shown = filterLanes(lanes, filter({ priorities: ["HIGH"] }));
    expect(shown.map(({ cards }) => cards.map(({ id }) => id))).toEqual([
      [11, 13],
      [],
      [],
    ]);
  });
});

describe("placeInColumn", () => {
  const high = filterLanes(lanes, filter({ priorities: ["HIGH"] }));

  it("is the same place when nothing is filtered", () => {
    for (const index of [0, 1, 2, 3]) {
      expect(placeInColumn(lanes, lanes, 21, { statusId: 1, index })).toEqual({
        statusId: 1,
        index,
      });
    }
    expect(placeInColumn(lanes, lanes, 11, { statusId: 2, index: 1 })).toEqual({
      statusId: 2,
      index: 1,
    });
  });

  it("puts the card before the shown card it was dropped on", () => {
    // 21 dropped before 13: in the column, before 13 (after 11 and 12).
    expect(placeInColumn(lanes, high, 21, { statusId: 1, index: 1 })).toEqual({
      statusId: 1,
      index: 2,
    });
    expect(placeInColumn(lanes, high, 21, { statusId: 1, index: 0 })).toEqual({
      statusId: 1,
      index: 0,
    });
  });

  it("puts the card right after the last shown card when dropped below it", () => {
    // After 13, before the hidden 14.
    expect(placeInColumn(lanes, high, 21, { statusId: 1, index: 2 })).toEqual({
      statusId: 1,
      index: 3,
    });
  });

  it("counts without the card itself, as the API does", () => {
    // 11 dropped below 13 in its own lane: others are 12, 13, 14; after 13.
    expect(placeInColumn(lanes, high, 11, { statusId: 1, index: 1 })).toEqual({
      statusId: 1,
      index: 2,
    });
  });

  it("puts the card at the end of a lane that shows no card", () => {
    expect(placeInColumn(lanes, high, 11, { statusId: 2, index: 0 })).toEqual({
      statusId: 2,
      index: 1,
    });
  });
});

describe("filterOptions", () => {
  it("lists the board's tags by name ignoring case, and its assignees", () => {
    const board: LaneView[] = [
      {
        ...lanes[0],
        cards: [
          card(1, { tags: [tag("beta"), tag("Alfa")], assignee: me }),
          card(2, { tags: [tag("Alfa")] }),
        ],
      },
    ];
    expect(filterOptions(board, filter({ tags: ["Gone"] }))).toEqual({
      // A tag in the address that no card has stays, so it can be removed.
      tags: ["Alfa", "beta", "Gone"],
      assignees: [{ id: 7, name: "Stian Larsen" }],
    });
  });
});
