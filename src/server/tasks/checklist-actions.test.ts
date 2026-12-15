// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

import { ApiError } from "../api/errors";

const refresh = vi.fn();
const changeChecklist = vi.fn();

vi.mock("next/cache", () => ({ refresh }));
vi.mock("../api/checklist", () => ({ changeChecklist }));
// The session is not what is tested here: the call gets a token.
vi.mock("../session/with-access-token", () => ({
  withAccessToken: (call: (token: string) => Promise<unknown>) => call("token"),
}));

const { changeChecklistAction } = await import("./checklist-actions");

const items = [
  { id: 1, text: "Book the room", done: true },
  { id: 2, text: "Send the invite", done: false },
];

beforeEach(() => {
  refresh.mockReset();
  changeChecklist.mockReset();
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("a checklist change", () => {
  it("is written with the text trimmed, and the page reads again", async () => {
    changeChecklist.mockResolvedValue({ taskId: 12, done: 1, total: 2, items });
    await expect(
      changeChecklistAction(
        { taskId: 12, change: { kind: "add", text: "  Send the invite " } },
        "nb",
      ),
    ).resolves.toEqual({ status: "saved", items });
    expect(changeChecklist).toHaveBeenCalledExactlyOnceWith("token", 12, {
      kind: "add",
      text: "Send the invite",
    });
    expect(refresh).toHaveBeenCalledOnce();
  });

  it.each([
    { kind: "tick", itemId: 2, done: true },
    { kind: "rename", itemId: 2, text: "Send it" },
    { kind: "move", itemId: 2, index: 0 },
    { kind: "remove", itemId: 2 },
  ] as const)("passes $kind on as it is", async (change) => {
    changeChecklist.mockResolvedValue({ taskId: 12, done: 1, total: 2, items });
    await changeChecklistAction({ taskId: 12, change }, "en");
    expect(changeChecklist).toHaveBeenCalledWith("token", 12, change);
  });

  it.each([
    ["an empty text", { kind: "add", text: "   " }],
    ["a text of 501 characters", { kind: "add", text: "x".repeat(501) }],
    ["a tab", { kind: "rename", itemId: 2, text: "a\tb" }],
    ["a line break", { kind: "add", text: "a\nb" }],
    ["half a surrogate pair", { kind: "add", text: "a\ud800" }],
    ["an index below zero", { kind: "move", itemId: 2, index: -1 }],
    ["an item id of 0", { kind: "remove", itemId: 0 }],
    ["an unknown kind", { kind: "clear" }],
    ["an extra field", { kind: "remove", itemId: 2, text: "x" }],
  ])("asks nothing of the API for %s", async (_, change) => {
    await expect(
      changeChecklistAction(
        { taskId: 12, change: change as { kind: "remove"; itemId: number } },
        "nb",
      ),
    ).resolves.toEqual({ status: "invalid" });
    expect(changeChecklist).not.toHaveBeenCalled();
  });

  it("takes 500 characters, an emoji counted as one", async () => {
    changeChecklist.mockResolvedValue({ taskId: 12, done: 0, total: 0, items });
    const text = `${"x".repeat(499)}🎉`;
    await changeChecklistAction(
      { taskId: 12, change: { kind: "add", text } },
      "nb",
    );
    expect(changeChecklist).toHaveBeenCalledWith("token", 12, {
      kind: "add",
      text,
    });
  });

  it.each([
    [new ApiError("conflict", { status: 409 }), "full", false],
    [new ApiError("not_found", { status: 404 }), "notFound", true],
    [new ApiError("validation", { status: 400 }), "rejected", true],
    [new ApiError("server", { status: 500 }), "failed", false],
    [new ApiError("network"), "failed", false],
  ])("answers %s as %s", async (error, status, reads) => {
    changeChecklist.mockRejectedValue(error);
    await expect(
      changeChecklistAction(
        { taskId: 12, change: { kind: "add", text: "One more" } },
        "nb",
      ),
    ).resolves.toEqual({ status });
    expect(refresh).toHaveBeenCalledTimes(reads ? 1 : 0);
  });

  it("passes a token the API does not take on, for sign-in", async () => {
    changeChecklist.mockRejectedValue(new ApiError("unauthorized"));
    await expect(
      changeChecklistAction(
        { taskId: 12, change: { kind: "remove", itemId: 2 } },
        "nb",
      ),
    ).rejects.toMatchObject({ kind: "unauthorized" });
  });
});
