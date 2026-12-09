// @vitest-environment node
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { getBoard, moveBoardCard } from "./boards";

const fetchMock = vi.fn<(url: URL, init: RequestInit) => Promise<Response>>();

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
  vi.stubEnv("API_BASE_URL", "http://localhost:8080");
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

it.each(["abc", "0", "1/../user", "7?x=1", ""])(
  "refuses the id %j itself, and asks the API nothing",
  async (id) => {
    await expect(getBoard("token", id)).rejects.toMatchObject({
      kind: "not_found",
    });
    expect(fetchMock).not.toHaveBeenCalled();
  },
);

it("moves a card with a PUT of its place and the board's version", async () => {
  fetchMock.mockResolvedValue(
    Response.json({
      id: 7,
      name: "B",
      isDefault: false,
      version: 4,
      columns: [],
    }),
  );
  const board = await moveBoardCard("token", "7", 12, {
    statusId: 2,
    index: 0,
    version: 3,
  });
  expect(board.version).toBe(4);
  const [url, init] = fetchMock.mock.calls[0];
  expect(String(url)).toBe(
    "http://localhost:8080/api/v2/boards/7/cards/12/position",
  );
  expect(init.method).toBe("PUT");
  expect(JSON.parse(String(init.body))).toEqual({
    statusId: 2,
    index: 0,
    version: 3,
  });
});

it("gives a conflict for a board that changed", async () => {
  fetchMock.mockResolvedValue(
    Response.json({ success: false, code: "BOARD_CHANGED" }, { status: 409 }),
  );
  await expect(
    moveBoardCard("token", "7", 12, { statusId: 2, index: 0, version: 3 }),
  ).rejects.toMatchObject({ kind: "conflict" });
});

it.each([0, -1, 1.5, Number.NaN])(
  "refuses the card id %j itself, and asks the API nothing",
  async (cardId) => {
    await expect(
      moveBoardCard("token", "7", cardId, {
        statusId: 2,
        index: 0,
        version: 3,
      }),
    ).rejects.toMatchObject({ kind: "not_found" });
    expect(fetchMock).not.toHaveBeenCalled();
  },
);
