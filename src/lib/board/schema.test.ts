import { expect, it } from "vitest";

import { boardSummarySchema, cardSchema, tagSchema } from "./schema";

// A card as GET /api/v2/boards/{id} answers it (API 710f8ad).
const card = {
  id: 42,
  title: "Lag tilbud",
  priority: "MEDIUM",
  dueDate: "2026-12-24",
  tags: [],
  commentCount: 0,
  attachmentCount: 1,
  checklist: { done: 2, total: 5 },
  assignee: { id: 3, initials: "SL", name: "Stian Larsen" },
};

it("reads the checklist's count and the assignee", () => {
  const parsed = cardSchema.parse(card);
  expect(parsed.checklist).toEqual({ done: 2, total: 5 });
  expect(parsed.assignee).toEqual({
    id: 3,
    initials: "SL",
    name: "Stian Larsen",
  });
});

it("takes a card with no checklist and no assignee", () => {
  const parsed = cardSchema.parse({
    ...card,
    checklist: { done: 0, total: 0 },
    assignee: null,
  });
  expect(parsed.checklist).toEqual({ done: 0, total: 0 });
  expect(parsed.assignee).toBeNull();
});

it("takes an assignee without a name, who has no initials", () => {
  const assignee = { id: 3, initials: "", name: "" };
  expect(cardSchema.parse({ ...card, assignee }).assignee).toEqual(assignee);
});

it.each([
  { checklist: undefined },
  { checklist: { done: 1 } },
  { checklist: { done: -1, total: 2 } },
  { checklist: { done: 1.5, total: 2 } },
  { assignee: undefined },
  { assignee: { id: 0, initials: "SL", name: "S L" } },
  { assignee: { id: 3, name: "S L" } },
])("refuses a card with %j", (change) => {
  expect(cardSchema.safeParse({ ...card, ...change }).success).toBe(false);
});

// A board as GET /api/v2/boards lists it (API 31bed6c).
const summary = {
  id: 7,
  name: "Lansering",
  isDefault: false,
  taskCount: 5,
  visibleTaskCount: 3,
};

it("reads the count of the cards on show next to the count of all", () => {
  const parsed = boardSummarySchema.parse(summary);
  expect(parsed.taskCount).toBe(5);
  expect(parsed.visibleTaskCount).toBe(3);
});

it.each([
  { visibleTaskCount: undefined },
  { visibleTaskCount: null },
  { visibleTaskCount: -1 },
  { visibleTaskCount: 1.5 },
  { visibleTaskCount: "3" },
])("refuses a board summary with %j", (change) => {
  expect(boardSummarySchema.safeParse({ ...summary, ...change }).success).toBe(
    false,
  );
});

it("reads a tag's colour, and one it does not know as none", () => {
  expect(tagSchema.parse({ id: 1, name: "A", color: "teal" })).toEqual({
    id: 1,
    name: "A",
    color: "teal",
  });
  expect(tagSchema.parse({ id: 1, name: "A", color: null }).color).toBeNull();
  // A later API with a ninth colour: the tag takes its name's, the board is read.
  expect(tagSchema.parse({ id: 1, name: "A", color: "cyan" }).color).toBeNull();
  // An API before V6 sends none.
  expect(tagSchema.parse({ id: 1, name: "A" }).color).toBeUndefined();
});
