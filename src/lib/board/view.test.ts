import { expect, it } from "vitest";

import { tagTone } from "./columns";
import type { Card } from "./schema";
import { laneViews } from "./view";

const card = (id: number, dueDate: string | null): Card => ({
  id,
  title: `Card ${id}`,
  priority: "MEDIUM",
  dueDate,
  tags: [{ id: 1, name: "Design" }],
  commentCount: 1,
  attachmentCount: 0,
  checklist: { done: 0, total: 0 },
  assignee: null,
});

const board = {
  columns: [
    {
      statusId: 2,
      code: "IN_PROGRESS",
      name: "In progress",
      cards: [card(1, "2026-12-08"), card(2, null)],
    },
    {
      statusId: 3,
      code: "COMPLETED",
      name: "Completed",
      cards: [card(3, "2026-12-01")],
    },
  ],
};

it("settles the due date's text and tone, and the tags' colours, on the server", () => {
  const [progress, done] = laneViews(board, "2026-12-09", "nb");
  expect(progress.code).toBe("IN_PROGRESS");
  expect(progress.cards[0].due).toEqual({
    day: "2026-12-08",
    label: "8. des",
    state: "overdue",
  });
  expect(progress.cards[1].due).toBeNull();
  expect(progress.cards[0].tags).toEqual([
    { id: 1, name: "Design", tone: tagTone("Design") },
  ]);
  // A done card is never late.
  expect(done.cards[0].due?.state).toBe("done");
});

it("passes the checklist's count and the assignee on to the card", () => {
  const assigned: Card = {
    ...card(4, null),
    checklist: { done: 2, total: 5 },
    assignee: { id: 3, initials: "SL", name: "Stian Larsen" },
  };
  const [lane] = laneViews(
    { columns: [{ ...board.columns[0], cards: [assigned] }] },
    "2026-12-09",
    "nb",
  );
  expect(lane.cards[0].checklist).toEqual({ done: 2, total: 5 });
  expect(lane.cards[0].assignee).toEqual(assigned.assignee);
});
