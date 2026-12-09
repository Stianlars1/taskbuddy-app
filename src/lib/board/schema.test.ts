import { expect, it } from "vitest";

import { cardSchema } from "./schema";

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
