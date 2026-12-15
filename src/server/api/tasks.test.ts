// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createTask, getTask, patchTask } from "./tasks";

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

const task = {
  id: 40,
  title: "Lag tilbud",
  description: "Kort",
  content: "<p>Lang</p>",
  statusId: 2,
  priority: "HIGH",
  dueDate: "2026-12-08",
  tags: [{ id: 3, name: "Design" }],
  boardIds: [7],
  commentCount: 2,
  attachments: [
    { id: 5, fileName: "manus.pdf", mimeType: "application/pdf", size: 214000 },
    { id: 6, fileName: "gammel.png", mimeType: "image/png", size: null },
  ],
  assignee: { id: 1, initials: "KN", name: "Kari Nordmann" },
  checklist: {
    done: 1,
    total: 2,
    items: [
      { id: 8, text: "Ett", done: true },
      { id: 9, text: "To", done: false },
    ],
  },
  createdAt: "2026-12-08T10:15:30.123Z",
  updatedAt: null,
};

it("reads one task with a GET", async () => {
  fetchMock.mockResolvedValue(Response.json(task));
  await expect(getTask("token", 40)).resolves.toEqual(task);
  const [url, init] = fetchMock.mock.calls[0];
  expect(String(url)).toBe("http://localhost:8080/api/v2/tasks/40");
  expect(init.method).toBe("GET");
  expect(new Headers(init.headers).get("authorization")).toBe("Bearer token");
});

it("reads a task with nothing in it", async () => {
  const empty = {
    ...task,
    description: null,
    content: null,
    statusId: null,
    priority: null,
    dueDate: null,
    tags: [],
    attachments: [],
    assignee: null,
    checklist: { done: 0, total: 0, items: [] },
    createdAt: null,
  };
  fetchMock.mockResolvedValue(Response.json(empty));
  await expect(getTask("token", 40)).resolves.toEqual(empty);
});

it("gives not_found for a task that is not the user's", async () => {
  fetchMock.mockResolvedValue(
    Response.json(
      { success: false, code: "NOT_FOUND", message: "x", data: null },
      { status: 404 },
    ),
  );
  await expect(getTask("token", 41)).rejects.toMatchObject({
    kind: "not_found",
  });
});

it.each([
  ["a due date that is not a day", { dueDate: "2026-02-30" }],
  ["a priority it does not know", { priority: "URGENT" }],
  ["a checklist without items", { checklist: { done: 0, total: 0 } }],
  [
    "an attachment without a name",
    { attachments: [{ id: 5, mimeType: "x", size: 1 }] },
  ],
])("refuses %s", async (_name, change) => {
  fetchMock.mockResolvedValue(Response.json({ ...task, ...change }));
  await expect(getTask("token", 40)).rejects.toMatchObject({
    kind: "invalid_response",
  });
});

describe("patchTask", () => {
  it("sends only the keys that are there, null included", async () => {
    fetchMock.mockResolvedValue(Response.json({ ...task, dueDate: null }));
    await expect(
      patchTask("token", 40, {
        title: "Ny",
        dueDate: null,
        priority: undefined,
      }),
    ).resolves.toMatchObject({ id: 40, dueDate: null });
    const [url, init] = fetchMock.mock.calls[0];
    expect(String(url)).toBe("http://localhost:8080/api/v2/tasks/40");
    expect(init.method).toBe("PATCH");
    // `priority: undefined` is not sent: it would not be told from absent.
    expect(String(init.body)).toBe('{"title":"Ny","dueDate":null}');
  });

  it("leaves the due date out when it is not changed", async () => {
    fetchMock.mockResolvedValue(Response.json(task));
    await patchTask("token", 40, { title: "Ny" });
    expect(JSON.parse(String(fetchMock.mock.calls[0][1].body))).toEqual({
      title: "Ny",
    });
  });

  it.each([Number.NaN, -1, 0, 1.5, 1e21])(
    "asks nothing for an id the address cannot hold: %s",
    async (id) => {
      await expect(
        patchTask("token", id, { title: "Ny" }),
      ).rejects.toMatchObject({ kind: "not_found" });
      expect(fetchMock).not.toHaveBeenCalled();
    },
  );

  it("sends the tags by name, none as an empty list", async () => {
    fetchMock.mockImplementation(async () => Response.json(task));
    await patchTask("token", 40, { tags: ["Design", "a,b"] });
    await patchTask("token", 40, { tags: [] });
    expect(JSON.parse(String(fetchMock.mock.calls[0][1].body))).toEqual({
      tags: ["Design", "a,b"],
    });
    expect(JSON.parse(String(fetchMock.mock.calls[1][1].body))).toEqual({
      tags: [],
    });
  });

  it("sends the text, and the description only as null beside it", async () => {
    fetchMock.mockImplementation(async () => Response.json(task));
    await patchTask("token", 40, { content: "<p>Hei</p>", description: null });
    await patchTask("token", 40, { content: null });
    expect(String(fetchMock.mock.calls[0][1].body)).toBe(
      '{"content":"<p>Hei</p>","description":null}',
    );
    expect(String(fetchMock.mock.calls[1][1].body)).toBe('{"content":null}');
  });

  it("never sends a key it does not know", async () => {
    fetchMock.mockResolvedValue(Response.json(task));
    await patchTask("token", 40, {
      assigneeId: 1,
      ...({ labels: ["x"] } as object),
    });
    expect(JSON.parse(String(fetchMock.mock.calls[0][1].body))).toEqual({
      assigneeId: 1,
    });
  });

  it.each([
    [409, "conflict"],
    [413, "refused"],
    [400, "validation"],
    [404, "not_found"],
  ] as const)("gives HTTP %i as %s", async (status, kind) => {
    fetchMock.mockResolvedValue(
      Response.json(
        { success: false, code: "X", message: "x", data: null },
        { status },
      ),
    );
    await expect(patchTask("token", 40, { title: "Ny" })).rejects.toMatchObject(
      { kind, status },
    );
  });
});
