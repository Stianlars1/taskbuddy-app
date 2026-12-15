import { describe, expect, it } from "vitest";

import type { Board } from "@/lib/board/schema";

import type { Task } from "./schema";
import { fileKind, formatFileSize, taskView } from "./view";

const board: Pick<Board, "name" | "columns"> = {
  name: "Produktlansering",
  columns: [
    { statusId: 2, code: "IN_PROGRESS", name: "IN_PROGRESS", cards: [] },
    { statusId: 3, code: "COMPLETED", name: "COMPLETED", cards: [] },
    { statusId: 6, code: "DELETED", name: "DELETED", cards: [] },
    { statusId: 9, code: "SOMETHING_NEW", name: "SOMETHING_NEW", cards: [] },
  ],
};

const task: Task = {
  id: 40,
  title: "Ny forside",
  description: "Kort tekst",
  content: "<p>x</p>",
  statusId: 2,
  priority: "MEDIUM",
  dueDate: "2026-12-08",
  tags: [{ id: 3, name: "Design" }],
  boardIds: [7],
  commentCount: 2,
  attachments: [
    {
      id: 5,
      fileName: "manus.pdf",
      mimeType: "application/pdf",
      size: 214_000,
    },
    { id: 6, fileName: "skisse.png", mimeType: "image/png", size: 1_200_000 },
    { id: 7, fileName: "data.bin", mimeType: "", size: null },
  ],
  assignee: { id: 1, initials: "KN", name: "Kari Nordmann" },
  checklist: { done: 0, total: 0, items: [] },
  createdAt: null,
  updatedAt: null,
};
const text = {
  kind: "html",
  html: "<p>x</p>",
  hasText: true,
  removedImages: 0,
} as const;
const on = { today: "2026-12-08", locale: "nb", text };

describe("taskView", () => {
  it("settles what the panel shows", () => {
    expect(taskView(task, board, on)).toEqual({
      id: 40,
      title: "Ny forside",
      boardName: "Produktlansering",
      status: { code: "IN_PROGRESS", tone: "progress" },
      priority: "MEDIUM",
      due: { day: "2026-12-08", label: "8. des. 2026", state: "today" },
      tags: [{ id: 3, name: "Design", tone: expect.any(String) }],
      assignee: task.assignee,
      description: "Kort tekst",
      text,
      checklist: task.checklist,
      attachments: [
        { id: 5, fileName: "manus.pdf", kind: "pdf", size: "214 kB" },
        { id: 6, fileName: "skisse.png", kind: "image", size: "1,2 MB" },
        { id: 7, fileName: "data.bin", kind: "file", size: null },
      ],
      values: {
        title: "Ny forside",
        dueDate: "2026-12-08",
        priority: "MEDIUM",
        assigneeId: 1,
        statusId: 2,
        tags: ["Design"],
      },
      // The lanes only, in their order: not the bin, not a status it does
      // not know.
      statuses: [
        { statusId: 2, code: "IN_PROGRESS", tone: "progress" },
        { statusId: 3, code: "COMPLETED", tone: "done" },
      ],
    });
  });

  it("gives a tag the colour it has on the card", async () => {
    const { tagTone } = await import("@/lib/board/columns");
    expect(taskView(task, board, on).tags[0].tone).toBe(tagTone("Design"));
  });

  it("never makes a done task late", () => {
    const view = taskView(
      { ...task, statusId: 3, dueDate: "2020-01-06" },
      board,
      on,
    );
    expect(view.due?.state).toBe("done");
    expect(view.status).toEqual({ code: "COMPLETED", tone: "done" });
  });

  it("knows the statuses the board has no lane for", () => {
    expect(taskView({ ...task, statusId: 6 }, board, on).status).toEqual({
      code: "DELETED",
      tone: "deleted",
    });
  });

  it("has no status for one it does not know", () => {
    expect(taskView({ ...task, statusId: 9 }, board, on).status).toBeNull();
    expect(taskView({ ...task, statusId: 99 }, board, on).status).toBeNull();
    expect(taskView({ ...task, statusId: null }, board, on).status).toBeNull();
  });

  it("has no description when it is blank", () => {
    expect(
      taskView({ ...task, description: " \n " }, board, on).description,
    ).toBeNull();
    expect(
      taskView({ ...task, description: null }, board, on).description,
    ).toBeNull();
  });

  it("writes an overdue day in English", () => {
    expect(
      taskView({ ...task, dueDate: "2026-12-01" }, board, {
        ...on,
        locale: "en",
      }).due,
    ).toEqual({ day: "2026-12-01", label: "Dec 1, 2026", state: "overdue" });
  });
});

describe("formatFileSize", () => {
  it.each([
    [0, "nb", "0 B"],
    [999, "en", "999 byte"],
    [1000, "nb", "1 kB"],
    [214_499, "nb", "214 kB"],
    [1_200_000, "nb", "1,2 MB"],
    [1_200_000, "en", "1.2 MB"],
    [3_000_000_000, "en", "3 GB"],
  ])("writes %d bytes in %s as %j", (bytes, locale, expected) => {
    expect(formatFileSize(bytes, locale)).toBe(expected);
  });
});

describe("fileKind", () => {
  it.each([
    ["application/pdf", "pdf"],
    ["APPLICATION/PDF", "pdf"],
    ["image/png", "image"],
    ["image/svg+xml", "image"],
    ["text/plain", "file"],
    ["", "file"],
  ])("reads %j as %s", (mimeType, kind) => {
    expect(fileKind({ mimeType })).toBe(kind);
  });
});
