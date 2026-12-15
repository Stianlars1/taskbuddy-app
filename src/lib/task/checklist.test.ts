import { describe, expect, it } from "vitest";

import { applyChange, countsOf, type ShownItem } from "./checklist";

const items: ShownItem[] = [
  { id: 1, text: "One", done: false },
  { id: 2, text: "Two", done: true },
  { id: 3, text: "Three", done: false },
];

describe("a change as the panel shows it before the API answers", () => {
  it("adds at the end, trimmed and waiting for its id", () => {
    expect(applyChange(items, { kind: "add", text: " Four " }, -1)).toEqual([
      ...items,
      { id: -1, text: "Four", done: false, pending: true },
    ]);
  });

  it("ticks and renames only the item named", () => {
    expect(
      applyChange(items, { kind: "tick", itemId: 1, done: true }, -1)[0],
    ).toEqual({ id: 1, text: "One", done: true });
    expect(
      applyChange(items, { kind: "rename", itemId: 3, text: " Tre " }, -1)[2],
    ).toEqual({ id: 3, text: "Tre", done: false });
  });

  it("moves to an index of the list without the item, as the API does", () => {
    const ids = (list: ShownItem[]) => list.map(({ id }) => id);
    expect(
      ids(applyChange(items, { kind: "move", itemId: 1, index: 2 }, -1)),
    ).toEqual([2, 3, 1]);
    expect(
      ids(applyChange(items, { kind: "move", itemId: 3, index: 0 }, -1)),
    ).toEqual([3, 1, 2]);
    expect(
      ids(applyChange(items, { kind: "move", itemId: 2, index: 9 }, -1)),
    ).toEqual([1, 3, 2]);
  });

  it("removes, and leaves the list as it is for an item not there", () => {
    expect(applyChange(items, { kind: "remove", itemId: 2 }, -1)).toHaveLength(
      2,
    );
    expect(applyChange(items, { kind: "remove", itemId: 9 }, -1)).toEqual(
      items,
    );
    expect(
      applyChange(items, { kind: "move", itemId: 9, index: 0 }, -1),
    ).toEqual(items);
  });

  it("counts done and total", () => {
    expect(countsOf(items)).toEqual({ done: 1, total: 3 });
  });
});
