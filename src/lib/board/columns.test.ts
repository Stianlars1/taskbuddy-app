import { describe, expect, it } from "vitest";

import { boardFacts, lanesOf, tagTone, tagTones } from "./columns";
import type { Board, Card, Column } from "./schema";

const card = (id: number, dueDate: string | null = null): Card => ({
  id,
  title: `Card ${id}`,
  priority: null,
  dueDate,
  tags: [],
  commentCount: 0,
  attachmentCount: 0,
  checklist: { done: 0, total: 0 },
  assignee: null,
});

const column = (statusId: number, code: string, cards: Card[]): Column => ({
  statusId,
  code,
  name: code,
  cards,
});

// As the API sends it: one column per status, by status id.
const board: Board = {
  id: 1,
  name: "Launch",
  isDefault: true,
  version: 3,
  columns: [
    column(1, "PENDING", [card(10, "2026-12-08")]),
    column(2, "IN_PROGRESS", [card(20, "2026-12-09"), card(21, "2026-12-13")]),
    column(3, "COMPLETED", [card(30, "2026-12-01")]),
    column(4, "ON_HOLD", []),
    column(5, "CANCELLED", [card(50, "2026-12-01")]),
    column(6, "DELETED", [card(60, "2026-12-01")]),
    column(7, "CREATED", [card(70, "2026-12-20"), card(71)]),
  ],
};

describe("lanesOf", () => {
  it("shows five lanes in the design's order, without the cancelled and the deleted", () => {
    expect(lanesOf(board).map((lane) => [lane.code, lane.tone])).toEqual([
      ["CREATED", "created"],
      ["IN_PROGRESS", "progress"],
      ["PENDING", "pending"],
      ["ON_HOLD", "hold"],
      ["COMPLETED", "done"],
    ]);
  });

  it("leaves out a status the board does not have", () => {
    const without = { ...board, columns: board.columns.slice(1) };
    expect(lanesOf(without).map((lane) => lane.code)).not.toContain("PENDING");
  });
});

describe("boardFacts", () => {
  it("counts the cards on show, and the due dates of those not done", () => {
    expect(boardFacts(board, "2026-12-09")).toEqual({
      tasks: 6,
      overdue: 1,
      dueThisWeek: 2,
    });
  });
});

describe("tagTone", () => {
  it("gives a name the same tone every time, whatever its case", () => {
    expect(tagTone("Design")).toBe(tagTone("design"));
    expect(tagTone(" Design ")).toBe(tagTone("Design"));
    expect(tagTones).toContain(tagTone("Økonomi"));
  });

  it("takes the colour the user chose over the name's", () => {
    const own = tagTones.find((tone) => tone !== tagTone("Design"))!;
    expect(tagTone("Design", own)).toBe(own);
    expect(tagTone("Design", null)).toBe(tagTone("Design"));
    expect(tagTone("Design", undefined)).toBe(tagTone("Design"));
  });

  it("spreads names over more than one tone", () => {
    const names = ["Design", "Nettside", "Feil", "Support", "Økonomi", "Språk"];
    expect(new Set(names.map((name) => tagTone(name))).size).toBeGreaterThan(2);
  });
});
