// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { getMyBoard, getMyBoards } from "./my-boards";

const request = vi.hoisted(() => ({ cookies: {} as Record<string, string> }));
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) =>
      name in request.cookies ? { value: request.cookies[name] } : undefined,
  }),
}));
vi.mock("next-intl/server", () => ({ getLocale: async () => "nb" }));

const fetchMock = vi.fn<(url: URL, init: RequestInit) => Promise<Response>>();

beforeEach(() => {
  request.cookies = { tb_access: "good", tb_refresh: "r" };
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
  vi.stubEnv("API_BASE_URL", "http://localhost:8080");
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

const notFound = { digest: "NEXT_HTTP_ERROR_FALLBACK;404" };
const board = {
  id: 7,
  name: "Launch",
  isDefault: false,
  version: 2,
  columns: [
    {
      statusId: 7,
      code: "CREATED",
      name: "Created",
      cards: [
        {
          id: 70,
          title: "Write the press release",
          priority: "HIGH",
          dueDate: "2026-12-15",
          tags: [{ id: 1, name: "Marketing" }],
          commentCount: 2,
          attachmentCount: 0,
          checklist: { done: 0, total: 0 },
          assignee: null,
        },
      ],
    },
  ],
};

describe("the user's boards", () => {
  it("are asked for with the access token", async () => {
    const boards = [
      {
        id: 7,
        name: "Launch",
        isDefault: true,
        taskCount: 3,
        visibleTaskCount: 2,
      },
    ];
    fetchMock.mockResolvedValueOnce(Response.json(boards));
    expect(await getMyBoards()).toEqual(boards);
    const [url, init] = fetchMock.mock.lastCall!;
    expect(url.pathname).toBe("/api/v2/boards");
    expect(new Headers(init.headers).get("authorization")).toBe("Bearer good");
  });

  it("go to sign-in when the API does not take the token", async () => {
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 401 }));
    await expect(getMyBoards()).rejects.toMatchObject({
      digest: expect.stringMatching("^NEXT_REDIRECT;\\w+;/nb/sign-in;"),
    });
  });
});

describe("one board", () => {
  it("is read by its id", async () => {
    fetchMock.mockResolvedValueOnce(Response.json(board));
    expect(await getMyBoard("7")).toEqual(board);
    expect(fetchMock.mock.lastCall![0].pathname).toBe("/api/v2/boards/7");
  });

  it.each(["0", "07", "-1", "7a", "1".repeat(19), "..%2Fuser"])(
    "is not found for the id %j, and the API is not asked",
    async (id) => {
      await expect(getMyBoard(id)).rejects.toMatchObject(notFound);
      expect(fetchMock).not.toHaveBeenCalled();
    },
  );

  it("is not found when the API knows no such board for the user", async () => {
    fetchMock.mockResolvedValueOnce(
      Response.json(
        { success: false, code: "NOT_FOUND", message: "No board." },
        { status: 404 },
      ),
    );
    await expect(getMyBoard("8")).rejects.toMatchObject(notFound);
  });

  it("is an error, not a missing page, when the API is away", async () => {
    fetchMock.mockRejectedValueOnce(new TypeError("fetch failed"));
    await expect(getMyBoard("9")).rejects.toMatchObject({ kind: "network" });
  });
});
