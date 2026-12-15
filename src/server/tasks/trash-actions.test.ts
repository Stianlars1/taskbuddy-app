// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { Board } from "@/lib/board/schema";

import { ApiError } from "../api/errors";

const refresh = vi.fn();
const getBoard = vi.fn();
const moveBoardCard = vi.fn();

vi.mock("next/cache", () => ({ refresh }));
vi.mock("../api/boards", async (original) => ({
  ...(await original<typeof import("../api/boards")>()),
  getBoard,
  moveBoardCard,
}));
// The session is not what is tested here: the call gets a token.
vi.mock("../session/with-access-token", () => ({
  withAccessToken: (call: (token: string) => Promise<unknown>) => call("token"),
}));

const { deleteTaskAction, restoreTaskAction } = await import("./trash-actions");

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

/** Card 12 in IN_PROGRESS between 20 and 21, or (`deleted`) in the bin. */
const board = (version: number, deleted = false): Board => ({
  id: 3,
  name: "Launch",
  isDefault: false,
  version,
  columns: [
    { statusId: 7, code: "CREATED", name: "CREATED", cards: [card(30)] },
    {
      statusId: 2,
      code: "IN_PROGRESS",
      name: "IN_PROGRESS",
      cards: deleted ? [card(20), card(21)] : [card(20), card(12), card(21)],
    },
    {
      statusId: 6,
      code: "DELETED",
      name: "DELETED",
      cards: deleted ? [card(40), card(12)] : [card(40)],
    },
  ],
});

const changed = () => new ApiError("conflict", { status: 409 });

beforeEach(() => {
  refresh.mockReset();
  getBoard.mockReset();
  moveBoardCard.mockReset();
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("a delete", () => {
  it("moves the task to the bottom of the bin and says where it was", async () => {
    getBoard.mockResolvedValue(board(5));
    moveBoardCard.mockResolvedValue(board(6, true));
    await expect(
      deleteTaskAction({ taskId: 12, boardId: "3" }, "nb"),
    ).resolves.toEqual({
      status: "deleted",
      from: { statusId: 2, index: 1 },
    });
    expect(moveBoardCard).toHaveBeenCalledExactlyOnceWith("token", "3", 12, {
      statusId: 6,
      index: 1,
      version: 5,
    });
    expect(refresh).toHaveBeenCalledOnce();
  });

  it("reads the board again once when it changed meanwhile", async () => {
    getBoard.mockResolvedValueOnce(board(5)).mockResolvedValueOnce(board(7));
    moveBoardCard
      .mockRejectedValueOnce(changed())
      .mockResolvedValueOnce(board(8, true));
    await expect(
      deleteTaskAction({ taskId: 12, boardId: "3" }, "nb"),
    ).resolves.toMatchObject({ status: "deleted" });
    expect(moveBoardCard).toHaveBeenLastCalledWith("token", "3", 12, {
      statusId: 6,
      index: 1,
      version: 7,
    });
  });

  it("gives up after a second change, and the page reads the board", async () => {
    getBoard.mockResolvedValue(board(5));
    moveBoardCard.mockRejectedValue(changed());
    await expect(
      deleteTaskAction({ taskId: 12, boardId: "3" }, "nb"),
    ).resolves.toEqual({ status: "changed" });
    expect(moveBoardCard).toHaveBeenCalledTimes(2);
    expect(refresh).toHaveBeenCalledOnce();
  });

  it("moves nothing for a task already in the bin", async () => {
    getBoard.mockResolvedValue(board(5, true));
    await expect(
      deleteTaskAction({ taskId: 12, boardId: "3" }, "nb"),
    ).resolves.toEqual({ status: "changed" });
    expect(moveBoardCard).not.toHaveBeenCalled();
  });

  it("says a task that is not on the board is not found", async () => {
    getBoard.mockResolvedValue(board(5));
    await expect(
      deleteTaskAction({ taskId: 99, boardId: "3" }, "nb"),
    ).resolves.toEqual({ status: "notFound" });
    expect(moveBoardCard).not.toHaveBeenCalled();
    expect(refresh).toHaveBeenCalledOnce();
  });

  it("fails without reading the page when the API is away", async () => {
    getBoard.mockRejectedValue(new ApiError("network"));
    await expect(
      deleteTaskAction({ taskId: 12, boardId: "3" }, "nb"),
    ).resolves.toEqual({ status: "failed" });
    expect(refresh).not.toHaveBeenCalled();
  });

  it("passes a token the API does not take on, for sign-in", async () => {
    getBoard.mockRejectedValue(new ApiError("unauthorized"));
    await expect(
      deleteTaskAction({ taskId: 12, boardId: "3" }, "nb"),
    ).rejects.toMatchObject({ kind: "unauthorized" });
  });

  it.each([
    { taskId: 0, boardId: "3" },
    { taskId: 1.5, boardId: "3" },
    { taskId: 12, boardId: "3/../4" },
    { taskId: 12, boardId: "3", extra: true },
  ])("asks nothing of the API for %o", async (input) => {
    await expect(
      deleteTaskAction(input as { taskId: number; boardId: string }, "nb"),
    ).resolves.toEqual({ status: "failed" });
    expect(getBoard).not.toHaveBeenCalled();
  });
});

describe("an undo", () => {
  const undo = { taskId: 12, boardId: "3", statusId: 2, index: 1 };

  it("moves the task back to its status and place", async () => {
    getBoard.mockResolvedValue(board(6, true));
    moveBoardCard.mockResolvedValue(board(7));
    await expect(restoreTaskAction(undo, "nb")).resolves.toEqual({
      status: "restored",
    });
    expect(moveBoardCard).toHaveBeenCalledExactlyOnceWith("token", "3", 12, {
      statusId: 2,
      index: 1,
      version: 6,
    });
    expect(refresh).toHaveBeenCalledOnce();
  });

  it("puts it last when the column has fewer cards now", async () => {
    getBoard.mockResolvedValue(board(6, true));
    moveBoardCard.mockResolvedValue(board(7));
    await restoreTaskAction({ ...undo, index: 9 }, "nb");
    expect(moveBoardCard).toHaveBeenCalledWith("token", "3", 12, {
      statusId: 2,
      index: 2,
      version: 6,
    });
  });

  it("reads the board again once when it changed meanwhile", async () => {
    getBoard
      .mockResolvedValueOnce(board(6, true))
      .mockResolvedValueOnce(board(9, true));
    moveBoardCard
      .mockRejectedValueOnce(changed())
      .mockResolvedValueOnce(board(10));
    await expect(restoreTaskAction(undo, "nb")).resolves.toEqual({
      status: "restored",
    });
    expect(moveBoardCard).toHaveBeenLastCalledWith("token", "3", 12, {
      statusId: 2,
      index: 1,
      version: 9,
    });
  });

  it("says changed after a second change", async () => {
    getBoard.mockResolvedValue(board(6, true));
    moveBoardCard.mockRejectedValue(changed());
    await expect(restoreTaskAction(undo, "nb")).resolves.toEqual({
      status: "changed",
    });
    expect(moveBoardCard).toHaveBeenCalledTimes(2);
  });

  it("moves nothing when the task is back already", async () => {
    getBoard.mockResolvedValue(board(7));
    await expect(restoreTaskAction(undo, "nb")).resolves.toEqual({
      status: "restored",
    });
    expect(moveBoardCard).not.toHaveBeenCalled();
  });

  it("leaves a task taken out of the bin elsewhere where it is", async () => {
    getBoard.mockResolvedValue(board(7));
    await expect(
      restoreTaskAction({ ...undo, statusId: 7 }, "nb"),
    ).resolves.toEqual({ status: "moved" });
    expect(moveBoardCard).not.toHaveBeenCalled();
  });

  it("fails without reading the page when the API is away", async () => {
    getBoard.mockResolvedValue(board(6, true));
    moveBoardCard.mockRejectedValue(new ApiError("server", { status: 500 }));
    await expect(restoreTaskAction(undo, "nb")).resolves.toEqual({
      status: "failed",
    });
    expect(refresh).not.toHaveBeenCalled();
  });

  it("asks nothing of the API for an index below zero", async () => {
    await expect(
      restoreTaskAction({ ...undo, index: -1 }, "nb"),
    ).resolves.toEqual({ status: "failed" });
    expect(getBoard).not.toHaveBeenCalled();
  });
});
