// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

import { ApiError } from "../api/errors";

const getTags = vi.fn();
const patchTag = vi.fn();
const deleteTag = vi.fn();
const refresh = vi.fn();

vi.mock("next/cache", () => ({ refresh }));
vi.mock("../api/tags", () => ({ getTags, patchTag, deleteTag }));
// The session is not what is tested here: the call gets a token, and a token
// the API does not take is withAccessToken's to send to sign-in.
vi.mock("../session/with-access-token", () => ({
  withAccessToken: (call: (token: string) => Promise<unknown>) => call("token"),
}));

const { changeTagAction, deleteTagAction, tagSuggestionsAction } =
  await import("./actions");
const { tagRefusalOf } = await import("./refusal");

beforeEach(() => {
  for (const mock of [getTags, patchTag, deleteTag, refresh]) mock.mockReset();
  vi.spyOn(console, "error").mockImplementation(() => {});
});

const apiError = (
  kind: ConstructorParameters<typeof ApiError>[0],
  status?: number,
  code?: string,
) => new ApiError(kind, { status, code });

describe("tagRefusalOf", () => {
  it("tells each of the API's answers apart", () => {
    expect(tagRefusalOf(apiError("conflict", 409, "TAG_NAME_TAKEN"))).toBe(
      "taken",
    );
    expect(tagRefusalOf(apiError("conflict", 409, "TAG_BUSY"))).toBe("busy");
    expect(tagRefusalOf(apiError("not_found", 404, "NOT_FOUND"))).toBe("gone");
    expect(tagRefusalOf(apiError("validation", 400, "VALIDATION_FAILED"))).toBe(
      "rejected",
    );
    expect(tagRefusalOf(apiError("network"))).toBe("unknown");
    expect(tagRefusalOf(apiError("server", 500))).toBe("failed");
    expect(tagRefusalOf(apiError("refused", 403))).toBe("failed");
    expect(tagRefusalOf(apiError("invalid_response", 200))).toBe("failed");
    // Another conflict is not a name or a lock: nothing to try again.
    expect(tagRefusalOf(apiError("conflict", 409, "BOARD_CHANGED"))).toBe(
      "failed",
    );
  });
});

describe("changeTagAction", () => {
  it("sends only what changed, and reads the page again when saved", async () => {
    patchTag.mockResolvedValue({
      id: 7,
      name: "Design work",
      color: "violet",
      taskCount: 2,
    });
    await expect(
      changeTagAction(
        { tagId: 7, name: "  Design work ", color: "violet" },
        "en",
      ),
    ).resolves.toEqual({
      status: "saved",
      name: "Design work",
      tone: "violet",
    });
    expect(patchTag).toHaveBeenCalledWith("token", 7, {
      name: "Design work",
      color: "violet",
    });
    expect(refresh).toHaveBeenCalledOnce();
  });

  it("answers a tag with no colour of its own in its name's", async () => {
    patchTag.mockResolvedValue({
      id: 7,
      name: "Ops",
      color: null,
      taskCount: 0,
    });
    const result = await changeTagAction({ tagId: 7, name: "Ops" }, "en");
    expect(result).toMatchObject({ status: "saved", name: "Ops" });
    expect(patchTag).toHaveBeenCalledWith("token", 7, { name: "Ops" });
  });

  it.each([
    ["nothing", { tagId: 7 }],
    ["a blank name", { tagId: 7, name: "   " }],
    ["a name of 256", { tagId: 7, name: "x".repeat(256) }],
    ["a line break", { tagId: 7, name: "a\nb" }],
    ["a colour it does not know", { tagId: 7, color: "purple" }],
    ["no colour (the design offers none)", { tagId: 7, color: null }],
    ["another field", { tagId: 7, name: "A", taskCount: 3 }],
    ["an id that is not one", { tagId: 0, name: "A" }],
    ["an id past the safe integers", { tagId: 2 ** 53, name: "A" }],
  ])("refuses %s without asking the API", async (_, input) => {
    await expect(changeTagAction(input as never, "en")).resolves.toEqual({
      status: "rejected",
    });
    expect(patchTag).not.toHaveBeenCalled();
    expect(refresh).not.toHaveBeenCalled();
  });

  it.each([
    [apiError("conflict", 409, "TAG_NAME_TAKEN"), "taken", false],
    [apiError("conflict", 409, "TAG_BUSY"), "busy", false],
    [apiError("not_found", 404, "NOT_FOUND"), "gone", true],
    [apiError("validation", 400, "VALIDATION_FAILED"), "rejected", false],
    [apiError("server", 500), "failed", false],
    [apiError("network"), "unknown", true],
  ] as const)(
    "maps %s to %s, and reads the page again only when it may have changed",
    async (error, status, refreshed) => {
      patchTag.mockRejectedValue(error);
      await expect(
        changeTagAction({ tagId: 7, name: "Bug" }, "en"),
      ).resolves.toEqual({ status });
      expect(refresh).toHaveBeenCalledTimes(refreshed ? 1 : 0);
    },
  );

  it("lets a token the API does not take go on to sign-in", async () => {
    const error = apiError("unauthorized", 401);
    patchTag.mockRejectedValue(error);
    await expect(changeTagAction({ tagId: 7, name: "Bug" }, "en")).rejects.toBe(
      error,
    );
  });

  it("lets a failure that is not the API's go on", async () => {
    const error = new TypeError("bug");
    patchTag.mockRejectedValue(error);
    await expect(changeTagAction({ tagId: 7, name: "Bug" }, "en")).rejects.toBe(
      error,
    );
  });
});

describe("deleteTagAction", () => {
  it("deletes the tag and reads the page again", async () => {
    deleteTag.mockResolvedValue(undefined);
    await expect(deleteTagAction(7, "en")).resolves.toEqual({
      status: "deleted",
    });
    expect(deleteTag).toHaveBeenCalledWith("token", 7);
    expect(refresh).toHaveBeenCalledOnce();
  });

  it.each([0, -1, 1.5, Number.NaN, "7"])(
    "refuses the id %s without asking the API",
    async (id) => {
      await expect(deleteTagAction(id as never, "en")).resolves.toEqual({
        status: "rejected",
      });
      expect(deleteTag).not.toHaveBeenCalled();
    },
  );

  it.each([
    [apiError("conflict", 409, "TAG_BUSY"), "busy", false],
    [apiError("not_found", 404, "NOT_FOUND"), "gone", true],
    [apiError("server", 500), "failed", false],
    [apiError("network"), "unknown", true],
  ] as const)("maps %s to %s", async (error, status, refreshed) => {
    deleteTag.mockRejectedValue(error);
    await expect(deleteTagAction(7, "en")).resolves.toEqual({ status });
    expect(refresh).toHaveBeenCalledTimes(refreshed ? 1 : 0);
  });
});

describe("tagSuggestionsAction", () => {
  it("offers each tag in its own colour, else its name's", async () => {
    getTags.mockResolvedValue([
      { id: 1, name: "Design", color: "red", taskCount: 2 },
      { id: 2, name: "Ops", color: null, taskCount: 0 },
    ]);
    const { tagTone } = await import("@/lib/board/columns");
    await expect(tagSuggestionsAction("en")).resolves.toEqual([
      { name: "Design", tone: "red" },
      { name: "Ops", tone: tagTone("Ops") },
    ]);
  });

  it("answers null when the tags cannot be read", async () => {
    getTags.mockRejectedValue(apiError("server", 500));
    await expect(tagSuggestionsAction("en")).resolves.toBeNull();
  });
});
