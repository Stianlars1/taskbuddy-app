// @vitest-environment node
import { beforeEach, expect, it, vi } from "vitest";

import { ApiError } from "../api/errors";

const refresh = vi.fn();
const moveBoardCard = vi.fn();

vi.mock("next/cache", () => ({ refresh }));
vi.mock("../api/boards", async (original) => ({
  ...(await original<typeof import("../api/boards")>()),
  moveBoardCard,
}));
// The session is not what is tested here: the call gets a token.
vi.mock("../session/with-access-token", () => ({
  withAccessToken: (call: (token: string) => Promise<unknown>) => call("token"),
}));

const { moveCardAction } = await import("./actions");

const move = { boardId: "7", cardId: 12, statusId: 2, index: 0, version: 3 };

beforeEach(() => {
  refresh.mockReset();
  moveBoardCard.mockReset();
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
