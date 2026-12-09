// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

import { ApiError } from "../api/errors";

const refresh = vi.fn();
const moveBoardCard = vi.fn();
const createTask = vi.fn();

vi.mock("next/cache", () => ({ refresh }));
vi.mock("../api/boards", async (original) => ({
  ...(await original<typeof import("../api/boards")>()),
  moveBoardCard,
}));
vi.mock("../api/tasks", () => ({ createTask }));
// The session is not what is tested here: the call gets a token.
vi.mock("../session/with-access-token", () => ({
  withAccessToken: (call: (token: string) => Promise<unknown>) => call("token"),
}));

const { createTaskAction, moveCardAction } = await import("./actions");

const move = { boardId: "7", cardId: 12, statusId: 2, index: 0, version: 3 };

beforeEach(() => {
  refresh.mockReset();
  moveBoardCard.mockReset();
  createTask.mockReset();
  vi.spyOn(console, "error").mockImplementation(() => {});
});

it("moves the card and has the page read the board again", async () => {
  moveBoardCard.mockResolvedValue({});
  await expect(moveCardAction(move, "nb")).resolves.toEqual({
    status: "moved",
  });
  expect(moveBoardCard).toHaveBeenCalledWith("token", "7", 12, {
    statusId: 2,
    index: 0,
    version: 3,
  });
  expect(refresh).toHaveBeenCalledOnce();
});

it("says the board changed, and reads it again, on a conflict", async () => {
  moveBoardCard.mockRejectedValue(new ApiError("conflict", { status: 409 }));
  await expect(moveCardAction(move, "en")).resolves.toEqual({
    status: "changed",
  });
  expect(refresh).toHaveBeenCalledOnce();
});

it.each(["validation", "not_found"] as const)(
  "fails, and reads the board again, on %s",
  async (kind) => {
    moveBoardCard.mockRejectedValue(new ApiError(kind));
    await expect(moveCardAction(move, "en")).resolves.toEqual({
      status: "failed",
    });
    expect(refresh).toHaveBeenCalledOnce();
  },
);

it.each(["network", "server", "invalid_response"] as const)(
  "fails without reading the board again on %s",
  async (kind) => {
    moveBoardCard.mockRejectedValue(new ApiError(kind));
    await expect(moveCardAction(move, "en")).resolves.toEqual({
      status: "failed",
    });
    expect(refresh).not.toHaveBeenCalled();
  },
);

it.each([
  { ...move, boardId: "7/../8" },
  { ...move, boardId: "0" },
  { ...move, cardId: 0 },
  { ...move, cardId: 1.5 },
  { ...move, statusId: -1 },
  { ...move, index: -1 },
  { ...move, index: 0.5 },
  { ...move, version: -1 },
  { ...move, version: "3" },
  null,
])("refuses %j without asking the API", async (input) => {
  await expect(
    moveCardAction(input as unknown as typeof move, "en"),
  ).resolves.toEqual({ status: "failed" });
  expect(moveBoardCard).not.toHaveBeenCalled();
  expect(refresh).not.toHaveBeenCalled();
});

it("lets an error that is not the API's through, as a redirect is", async () => {
  const redirect = new Error("NEXT_REDIRECT");
  moveBoardCard.mockRejectedValue(redirect);
  await expect(moveCardAction(move, "en")).rejects.toBe(redirect);
});

describe("createTaskAction", () => {
  const task = { boardId: "7", statusId: 2, title: "  Lag tilbud " };

  it("makes the task last in its lane, and has the page read the board again", async () => {
    createTask.mockResolvedValue({ task: { id: 40 } });
    await expect(createTaskAction(task, "nb")).resolves.toEqual({
      status: "created",
    });
    // Trimmed, the board's id as a number, and no `index`: last.
    expect(createTask).toHaveBeenCalledWith("token", {
      boardId: 7,
      statusId: 2,
      title: "Lag tilbud",
    });
    expect(createTask.mock.calls[0][1]).not.toHaveProperty("index");
    expect(refresh).toHaveBeenCalledOnce();
  });

  it("says the board changed, and reads it again, on BOARD_CHANGED", async () => {
    createTask.mockRejectedValue(new ApiError("conflict", { status: 409 }));
    await expect(createTaskAction(task, "en")).resolves.toEqual({
      status: "changed",
    });
    expect(refresh).toHaveBeenCalledOnce();
  });

  it.each(["validation", "not_found"] as const)(
    "fails, and reads the board again, on %s",
    async (kind) => {
      createTask.mockRejectedValue(new ApiError(kind));
      await expect(createTaskAction(task, "en")).resolves.toEqual({
        status: "failed",
      });
      expect(refresh).toHaveBeenCalledOnce();
    },
  );

  it.each(["refused", "not_configured"] as const)(
    "fails without reading the board again on %s",
    async (kind) => {
      createTask.mockRejectedValue(new ApiError(kind));
      await expect(createTaskAction(task, "en")).resolves.toEqual({
        status: "failed",
      });
      expect(refresh).not.toHaveBeenCalled();
    },
  );

  // The task may have been made: trying again blindly could make it twice.
  it.each(["network", "server"] as const)(
    "does not know whether it was made on %s, and reads nothing",
    async (kind) => {
      createTask.mockRejectedValue(new ApiError(kind));
      await expect(createTaskAction(task, "en")).resolves.toEqual({
        status: "unknown",
      });
      expect(refresh).not.toHaveBeenCalled();
    },
  );

  it("does not know whether it was made on an answer it cannot read, and reads the board", async () => {
    createTask.mockRejectedValue(new ApiError("invalid_response"));
    await expect(createTaskAction(task, "en")).resolves.toEqual({
      status: "unknown",
    });
    expect(refresh).toHaveBeenCalledOnce();
  });

  it("counts an emoji as one character, as the API does", async () => {
    createTask.mockResolvedValue({ task: { id: 42 } });
    const title = "🎉".repeat(255);
    await expect(createTaskAction({ ...task, title }, "en")).resolves.toEqual({
      status: "created",
    });
    await expect(
      createTaskAction({ ...task, title: title + "🎉" }, "en"),
    ).resolves.toEqual({ status: "invalid" });
  });

  it.each([
    "",
    "   ",
    "x".repeat(256),
    "Linje\nto",
    "Med\ttab",
    "Slett\u007f",
    "Linje\u2028skille",
    "Halv\ud83d",
  ])("calls the title %j invalid without asking the API", async (title) => {
    await expect(createTaskAction({ ...task, title }, "en")).resolves.toEqual({
      status: "invalid",
    });
    expect(createTask).not.toHaveBeenCalled();
  });

  it("takes a title of 255 characters", async () => {
    createTask.mockResolvedValue({ task: { id: 41 } });
    const title = "x".repeat(255);
    await expect(createTaskAction({ ...task, title }, "en")).resolves.toEqual({
      status: "created",
    });
  });

  it.each([
    { ...task, boardId: "7/../8" },
    { ...task, boardId: "0" },
    { ...task, boardId: "999999999999999999" },
    { ...task, statusId: 0 },
    { ...task, statusId: 1.5 },
    null,
  ])("refuses %j without asking the API", async (input) => {
    await expect(
      createTaskAction(input as unknown as typeof task, "en"),
    ).resolves.toEqual({ status: "failed" });
    expect(createTask).not.toHaveBeenCalled();
    expect(refresh).not.toHaveBeenCalled();
  });

  it("lets an error that is not the API's through, as a redirect is", async () => {
    const redirect = new Error("NEXT_REDIRECT");
    createTask.mockRejectedValue(redirect);
    await expect(createTaskAction(task, "en")).rejects.toBe(redirect);
  });
});
