// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { Board } from "@/lib/board/schema";
import type { Task } from "@/lib/task/schema";

import { ApiError } from "../api/errors";

const refresh = vi.fn();
const patchTask = vi.fn();
const getBoard = vi.fn();
const moveBoardCard = vi.fn();

vi.mock("next/cache", () => ({ refresh }));
vi.mock("../api/tasks", () => ({ patchTask }));
vi.mock("../api/boards", async (original) => ({
  ...(await original<typeof import("../api/boards")>()),
  getBoard,
  moveBoardCard,
}));
// The session is not what is tested here: the call gets a token.
vi.mock("../session/with-access-token", () => ({
  withAccessToken: (call: (token: string) => Promise<unknown>) => call("token"),
}));

const { saveTaskAction } = await import("./actions");

const task = {
  id: 12,
  title: "Ny tittel",
  description: null,
  content: null,
  statusId: 7,
  priority: "HIGH",
  dueDate: null,
  tags: [],
  boardIds: [3],
  commentCount: 0,
  attachments: [],
  assignee: null,
  checklist: { done: 0, total: 0, items: [] },
  createdAt: null,
  updatedAt: null,
} satisfies Task;

const card = (id: number) => ({
  id,
  title: `Card ${id}`,
  priority: null,
  dueDate: null,
  tags: [],
  commentCount: 0,
  attachmentCount: 0,
  checklist: { done: 0, total: 0 },
  assignee: null,
});

const board = (version: number): Board => ({
  id: 3,
  name: "Launch",
  isDefault: false,
  version,
  columns: [
    { statusId: 7, code: "CREATED", name: "CREATED", cards: [card(12)] },
    {
      statusId: 2,
      code: "IN_PROGRESS",
      name: "IN_PROGRESS",
      cards: [card(20), card(21)],
    },
  ],
});

const busy = () => new ApiError("conflict", { status: 409 });

beforeEach(() => {
  refresh.mockReset();
  patchTask.mockReset();
  getBoard.mockReset();
  moveBoardCard.mockReset();
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("a patch", () => {
  it("sends only the changed fields, and reads the page again", async () => {
    patchTask.mockResolvedValue(task);
    await expect(
      saveTaskAction(
        { taskId: 12, boardId: "3", changes: { title: " Ny tittel " } },
        "nb",
      ),
    ).resolves.toEqual({
      status: "saved",
      saved: {
        title: "Ny tittel",
        dueDate: null,
        priority: "HIGH",
        assigneeId: null,
        statusId: 7,
        tags: [],
      },
    });
    // Trimmed, and no due date: the task keeps having none.
    expect(patchTask).toHaveBeenCalledWith("token", 12, { title: "Ny tittel" });
    expect(Object.keys(patchTask.mock.calls[0][2])).toEqual(["title"]);
    expect(getBoard).not.toHaveBeenCalled();
    expect(refresh).toHaveBeenCalledOnce();
  });

  it("sends a removed due date as null", async () => {
    patchTask.mockResolvedValue(task);
    await saveTaskAction(
      { taskId: 12, boardId: "3", changes: { dueDate: null } },
      "en",
    );
    expect(patchTask).toHaveBeenCalledWith("token", 12, { dueDate: null });
  });

  it("is sent once more when the task was busy", async () => {
    patchTask.mockRejectedValueOnce(busy()).mockResolvedValueOnce(task);
    await expect(
      saveTaskAction(
        { taskId: 12, boardId: "3", changes: { priority: "HIGH" } },
        "en",
      ),
    ).resolves.toMatchObject({ status: "saved" });
    expect(patchTask).toHaveBeenCalledTimes(2);
  });

  it("says busy when the task was busy twice, and saves nothing", async () => {
    patchTask.mockRejectedValue(busy());
    await expect(
      saveTaskAction(
        { taskId: 12, boardId: "3", changes: { priority: "HIGH" } },
        "en",
      ),
    ).resolves.toEqual({ status: "busy" });
    expect(patchTask).toHaveBeenCalledTimes(2);
    expect(refresh).not.toHaveBeenCalled();
  });

  it.each([
    [new ApiError("refused", { status: 413 }), "tooLarge"],
    [new ApiError("validation", { status: 400 }), "rejected"],
    [new ApiError("network"), "failed"],
    [new ApiError("server", { status: 500 }), "failed"],
  ])("maps %s", async (error, status) => {
    patchTask.mockRejectedValue(error);
    await expect(
      saveTaskAction(
        { taskId: 12, boardId: "3", changes: { title: "x" } },
        "en",
      ),
    ).resolves.toEqual({ status });
    expect(patchTask).toHaveBeenCalledOnce();
  });

  it("sends the text, and the folded description as null", async () => {
    patchTask.mockResolvedValue(task);
    await expect(
      saveTaskAction(
        {
          taskId: 12,
          boardId: "3",
          changes: { content: "<p>Hei</p>", description: null },
        },
        "nb",
      ),
    ).resolves.toMatchObject({ status: "saved" });
    expect(patchTask).toHaveBeenCalledWith("token", 12, {
      content: "<p>Hei</p>",
      description: null,
    });
  });

  it("sends an emptied text as null", async () => {
    patchTask.mockResolvedValue(task);
    await saveTaskAction(
      { taskId: 12, boardId: "3", changes: { content: null } },
      "en",
    );
    expect(patchTask).toHaveBeenCalledWith("token", 12, { content: null });
  });

  it.each([
    ["a description without a text", { description: null }],
    ["a text with an image", { content: '<p><img src="x"></p>' }],
    ["a blank text not sent as null", { content: " \n " }],
    ["a text longer than the API takes", { content: "x".repeat(100_001) }],
    ["a text with U+0000", { content: "<p>\u0000</p>" }],
  ])("asks nothing of the API for %s", async (_, changes) => {
    await expect(
      saveTaskAction(
        { taskId: 12, boardId: "3", changes: changes as never },
        "en",
      ),
    ).resolves.toEqual({ status: "invalid" });
    expect(patchTask).not.toHaveBeenCalled();
  });

  it("says not found, and reads the page again, for a task that is gone", async () => {
    patchTask.mockRejectedValue(new ApiError("not_found", { status: 404 }));
    await expect(
      saveTaskAction(
        { taskId: 12, boardId: "3", changes: { title: "x" } },
        "en",
      ),
    ).resolves.toEqual({ status: "notFound" });
    expect(refresh).toHaveBeenCalledOnce();
  });

  it.each([
    ["an unknown field", { changes: { labels: ["x"] } }],
    ["a day before 1970-01-02", { changes: { dueDate: "1970-01-01" } }],
    ["a title with a tab", { changes: { title: "a\tb" } }],
    ["a board id that cannot be one", { boardId: "../1" }],
    ["nothing to save", { changes: {} }],
    ["an extra key", { changes: {}, statusId: 2, version: 4 }],
  ])("asks nothing of the API for %s", async (_name, change) => {
    await expect(
      saveTaskAction(
        { taskId: 12, boardId: "3", changes: {}, ...change } as never,
        "en",
      ),
    ).resolves.toEqual({ status: "invalid" });
    expect(patchTask).not.toHaveBeenCalled();
    expect(getBoard).not.toHaveBeenCalled();
  });
});

describe("a status", () => {
  it("moves the card to the bottom of the lane on the board's version", async () => {
    getBoard.mockResolvedValue(board(5));
    moveBoardCard.mockResolvedValue({});
    await expect(
      saveTaskAction(
        { taskId: 12, boardId: "3", changes: {}, statusId: 2 },
        "en",
      ),
    ).resolves.toEqual({ status: "saved", saved: { statusId: 2 } });
    expect(patchTask).not.toHaveBeenCalled();
    expect(moveBoardCard).toHaveBeenCalledWith("token", "3", 12, {
      statusId: 2,
      index: 2,
      version: 5,
    });
    expect(refresh).toHaveBeenCalledOnce();
  });

  it("reads the board again once when it changed meanwhile", async () => {
    getBoard.mockResolvedValueOnce(board(5)).mockResolvedValueOnce(board(6));
    moveBoardCard.mockRejectedValueOnce(busy()).mockResolvedValueOnce({});
    await expect(
      saveTaskAction(
        { taskId: 12, boardId: "3", changes: {}, statusId: 2 },
        "en",
      ),
    ).resolves.toMatchObject({ status: "saved" });
    expect(moveBoardCard).toHaveBeenLastCalledWith("token", "3", 12, {
      statusId: 2,
      index: 2,
      version: 6,
    });
  });

  it("leaves a token the API does not take to the session: sign-in", async () => {
    const unauthorized = new ApiError("unauthorized", { status: 401 });
    patchTask.mockRejectedValue(unauthorized);
    await expect(
      saveTaskAction(
        { taskId: 12, boardId: "3", changes: { title: "Ny tittel" } },
        "en",
      ),
    ).rejects.toBe(unauthorized);

    // Also when the patch went through and the move is refused.
    patchTask.mockResolvedValue(task);
    getBoard.mockRejectedValue(unauthorized);
    await expect(
      saveTaskAction(
        {
          taskId: 12,
          boardId: "3",
          changes: { title: "Ny tittel" },
          statusId: 2,
        },
        "en",
      ),
    ).rejects.toBe(unauthorized);
  });

  it("keeps the patch, and says so, when the board changed twice", async () => {
    patchTask.mockResolvedValue(task);
    getBoard.mockResolvedValue(board(5));
    moveBoardCard.mockRejectedValue(busy());
    await expect(
      saveTaskAction(
        {
          taskId: 12,
          boardId: "3",
          changes: { title: "Ny tittel" },
          statusId: 2,
        },
        "en",
      ),
    ).resolves.toMatchObject({
      status: "statusNotSaved",
      reason: "changed",
      saved: { title: "Ny tittel", statusId: 7 },
    });
    expect(moveBoardCard).toHaveBeenCalledTimes(2);
    expect(refresh).toHaveBeenCalledOnce();
  });

  it("does not move a card already in the lane", async () => {
    getBoard.mockResolvedValue(board(5));
    await expect(
      saveTaskAction(
        { taskId: 12, boardId: "3", changes: {}, statusId: 7 },
        "en",
      ),
    ).resolves.toMatchObject({ status: "saved" });
    expect(moveBoardCard).not.toHaveBeenCalled();
  });

  it("says not found for a card that is not on the board", async () => {
    getBoard.mockResolvedValue(board(5));
    await expect(
      saveTaskAction(
        { taskId: 99, boardId: "3", changes: {}, statusId: 2 },
        "en",
      ),
    ).resolves.toEqual({ status: "notFound" });
    expect(moveBoardCard).not.toHaveBeenCalled();
  });

  it("is not tried when the patch failed", async () => {
    patchTask.mockRejectedValue(new ApiError("validation", { status: 400 }));
    await saveTaskAction(
      { taskId: 12, boardId: "3", changes: { title: "x" }, statusId: 2 },
      "en",
    );
    expect(getBoard).not.toHaveBeenCalled();
  });
});
