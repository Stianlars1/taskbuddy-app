// @vitest-environment node
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { createTask } from "./tasks";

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

it("makes a task with a POST of the board, the status and the title", async () => {
  fetchMock.mockResolvedValue(
    Response.json(
      { task: { id: 40, title: "Lag tilbud" }, board: { id: 7 } },
      { status: 201, headers: { location: "/api/v2/tasks/40" } },
    ),
  );
  await expect(
    createTask("token", { boardId: 7, statusId: 2, title: "Lag tilbud" }),
  ).resolves.toEqual({ task: { id: 40 } });
  const [url, init] = fetchMock.mock.calls[0];
  expect(String(url)).toBe("http://localhost:8080/api/v2/tasks");
  expect(init.method).toBe("POST");
  // No `index`: the API puts the task last.
  expect(JSON.parse(String(init.body))).toEqual({
    boardId: 7,
    statusId: 2,
    title: "Lag tilbud",
  });
});

it("gives a conflict when the board was held too long", async () => {
  fetchMock.mockResolvedValue(
    Response.json(
      { success: false, code: "BOARD_CHANGED", message: "x", data: null },
      { status: 409 },
    ),
  );
  await expect(
    createTask("token", { boardId: 7, statusId: 2, title: "T" }),
  ).rejects.toMatchObject({ kind: "conflict" });
});
