import { describe, expect, it } from "vitest";

import {
  changesBetween,
  editedAfterSave,
  isUnchanged,
  maxTags,
  sameField,
  sameTags,
  taskChangesSchema,
  type TaskValues,
} from "./edit";

const saved: TaskValues = {
  title: "Lag tilbud",
  dueDate: null,
  priority: "MEDIUM",
  assigneeId: 1,
  statusId: 7,
  tags: ["Design", "Kunde"],
};

describe("changesBetween", () => {
  it("has nothing when nothing changed", () => {
    expect(changesBetween(saved, { ...saved })).toEqual({ changes: {} });
    expect(isUnchanged(saved, { ...saved })).toBe(true);
  });

  it("leaves the due date out when only the title changed", () => {
    // The done-check: a task without a due date is saved without getting one.
    const { changes } = changesBetween(saved, { ...saved, title: "Ny" });
    expect(changes).toEqual({ title: "Ny" });
    expect("dueDate" in changes).toBe(false);
  });

  it("sends a set due date as its day, and a removed one as null", () => {
    expect(
      changesBetween(saved, { ...saved, dueDate: "2026-03-29" }).changes,
    ).toEqual({ dueDate: "2026-03-29" });
    expect(
      changesBetween(
        { ...saved, dueDate: "2026-03-29" },
        { ...saved, dueDate: null },
      ).changes,
    ).toEqual({ dueDate: null });
  });

  it("removes the priority and the assignee with null", () => {
    expect(
      changesBetween(saved, { ...saved, priority: null, assigneeId: null })
        .changes,
    ).toEqual({ priority: null, assigneeId: null });
  });

  it("counts a title as changed only once trimmed", () => {
    expect(isUnchanged(saved, { ...saved, title: "  Lag tilbud " })).toBe(true);
    expect(changesBetween(saved, { ...saved, title: " Ny " }).changes).toEqual({
      title: "Ny",
    });
  });

  it("gives the status apart from the patch", () => {
    expect(changesBetween(saved, { ...saved, statusId: 2 })).toEqual({
      changes: {},
      statusId: 2,
    });
  });
});

describe("taskChangesSchema", () => {
  it("keeps absent apart from null", () => {
    expect(taskChangesSchema.parse({ title: "x" })).toEqual({ title: "x" });
    expect("dueDate" in taskChangesSchema.parse({ title: "x" })).toBe(false);
    expect(taskChangesSchema.parse({ dueDate: null })).toEqual({
      dueDate: null,
    });
  });

  it.each([
    ["an unknown field", { labels: ["x"] }],
    ["tags that are not a list", { tags: "Design" }],
    ["tags as null", { tags: null }],
    ["an empty tag", { tags: ["Design", "  "] }],
    ["a tag with a line break", { tags: ["a\nb"] }],
    ["a tag over 255 characters", { tags: ["x".repeat(256)] }],
    [
      "more than 30 tags",
      { tags: Array.from({ length: 31 }, (_, i) => `t${i}`) },
    ],
    ["a day that does not exist", { dueDate: "2026-02-30" }],
    ["a day before 1970-01-02", { dueDate: "1970-01-01" }],
    ["a day not written YYYY-MM-DD", { dueDate: "2026-3-1" }],
    ["an empty title", { title: "  " }],
    ["a title with a line break", { title: "a\nb" }],
    ["a title over 255 characters", { title: "x".repeat(256) }],
    ["a priority the API does not know", { priority: "URGENT" }],
    ["an assignee that is not an id", { assigneeId: 0 }],
    ["the old description removed without a text", { description: null }],
    // The key is there, its value is not: the patch would drop it.
    [
      "the old description removed beside an undefined text",
      { description: null, content: undefined },
    ],
  ])("refuses %s", (_name, changes) => {
    expect(taskChangesSchema.safeParse(changes).success).toBe(false);
  });

  it("takes tags as names, trimmed, none included", () => {
    expect(taskChangesSchema.parse({ tags: [" Design "] })).toEqual({
      tags: ["Design"],
    });
    expect(taskChangesSchema.parse({ tags: [] })).toEqual({ tags: [] });
    const thirty = Array.from({ length: maxTags }, (_, i) => `t${i}`);
    expect(taskChangesSchema.safeParse({ tags: thirty }).success).toBe(true);
  });

  it("takes 255 emoji as a title", () => {
    expect(
      taskChangesSchema.safeParse({ title: "😀".repeat(255) }).success,
    ).toBe(true);
  });
});

describe("tags", () => {
  it("are a change only when the set of names is another", () => {
    expect(isUnchanged(saved, { ...saved, tags: ["Kunde", "Design"] })).toBe(
      true,
    );
    expect(sameTags(["a", "b"], ["b", "a"])).toBe(true);
    expect(sameTags(["a"], ["A"])).toBe(false);
    expect(sameTags(["a", "a"], ["a", "b"])).toBe(false);
    expect(
      changesBetween(saved, { ...saved, tags: ["Design", "Ny"] }).changes,
    ).toEqual({ tags: ["Design", "Ny"] });
    expect(changesBetween(saved, { ...saved, tags: [] }).changes).toEqual({
      tags: [],
    });
  });

  it("are left out of the patch when only another field changed", () => {
    const { changes } = changesBetween(saved, { ...saved, priority: "LOW" });
    expect("tags" in changes).toBe(false);
  });
});

describe("sameField", () => {
  it("compares tags by their names, the other fields by value", () => {
    expect(sameField("tags", saved, { ...saved, tags: [...saved.tags] })).toBe(
      true,
    );
    expect(sameField("tags", saved, { ...saved, tags: ["Design"] })).toBe(
      false,
    );
    expect(sameField("title", saved, { ...saved })).toBe(true);
  });
});

describe("editedAfterSave", () => {
  const sent: TaskValues = {
    ...saved,
    title: "  Ny tittel ",
    statusId: 9,
  };
  const now: TaskValues = { ...saved, title: "Ny tittel" };
  const fromServer: Partial<TaskValues> = { ...now };

  it("takes the server's values for what was saved, status included", () => {
    expect(
      editedAfterSave(sent, sent, { ...now, statusId: 9 }, fromServer, true),
    ).toEqual({ ...now, statusId: 9 });
  });

  it("keeps a status whose move was not saved, so it stays to save", () => {
    // The patch answered with the task's old status (7): the edit (9) stays.
    const next = editedAfterSave(sent, sent, now, fromServer, false);
    expect(next).toEqual({ ...now, statusId: 9 });
    expect(changesBetween(now, next)).toEqual({ changes: {}, statusId: 9 });
  });

  it("keeps a field changed while the save was on its way", () => {
    const during = { ...sent, priority: "LOW" as const };
    const next = editedAfterSave(during, sent, now, fromServer, false);
    expect(next.priority).toBe("LOW");
    expect(next.title).toBe("Ny tittel");
    expect(changesBetween(now, next).changes).toEqual({ priority: "LOW" });
  });

  it("takes the server's tags, unless they were changed during the save", () => {
    const sentTags = { ...saved, tags: ["Design", "ny"] };
    const nowTags = { ...saved, tags: ["Design", "Ny"] };
    expect(
      editedAfterSave(sentTags, sentTags, nowTags, nowTags, true).tags,
    ).toEqual(["Design", "Ny"]);
    // A copy with the same names is not a change made during the save.
    const copy = { ...sentTags, tags: [...sentTags.tags] };
    expect(
      editedAfterSave(copy, sentTags, nowTags, nowTags, true).tags,
    ).toEqual(["Design", "Ny"]);
    const during = { ...sentTags, tags: ["Design"] };
    expect(
      editedAfterSave(during, sentTags, nowTags, nowTags, true).tags,
    ).toEqual(["Design"]);
  });

  it("leaves fields the server did not send as edited", () => {
    expect(editedAfterSave(sent, sent, now, {}, true)).toEqual(sent);
  });
});

describe("a title stored with spaces around it", () => {
  it("is not a change while it is not edited", () => {
    const old = { ...saved, title: "Lag tilbud " };
    expect(isUnchanged(old, { ...old })).toBe(true);
    expect(changesBetween(old, { ...old, priority: "LOW" }).changes).toEqual({
      priority: "LOW",
    });
  });
});
