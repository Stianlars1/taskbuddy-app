// @vitest-environment node
import { inspect } from "node:util";

import { beforeEach, describe, expect, it, vi } from "vitest";

import { maxPictureBytes } from "@/lib/profile/picture";

import { ApiError } from "../api/errors";

const getMe = vi.fn();
const patchMe = vi.fn();
const putPicture = vi.fn();
const removePicture = vi.fn();
vi.mock("../api/me", () => ({ getMe, patchMe, putPicture, removePicture }));
// The session is not what is tested here: the call gets a token, and a token
// the API does not take is withAccessToken's to send to sign-in.
// The locale is what a sign-in would be in: checked by the calls it gets.
const withAccessToken = vi.fn<
  (call: (token: string) => Promise<unknown>, locale?: string) => unknown
>((call) => call("token"));
vi.mock("../session/with-access-token", () => ({ withAccessToken }));

const {
  readProfileAction,
  removePictureAction,
  saveLanguageAction,
  saveNamesAction,
  uploadPictureAction,
} = await import("./profile-actions");

const link = () => `https://storage.example/p.png?sig=${Math.random()}`;
const me = (changes: Record<string, unknown> = {}) => ({
  firstName: "Kari",
  lastName: "Nordmann",
  email: "kari@example.test",
  language: "nb",
  timeZone: "Europe/Oslo",
  timeZoneMode: "AUTO",
  pictureUrl: null,
  pendingEmail: null,
  ...changes,
});

const error = vi.spyOn(console, "error");
beforeEach(() => {
  for (const mock of [getMe, patchMe, putPicture, removePicture]) {
    mock.mockReset();
  }
  withAccessToken.mockClear();
  error.mockReset().mockImplementation(() => {});
});

function form(values: Record<string, string | Blob>): FormData {
  const data = new FormData();
  for (const [name, value] of Object.entries(values)) data.set(name, value);
  return data;
}

const png = (size = 64) => {
  const bytes = new Uint8Array(size);
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  return new Blob([bytes]);
};

describe("saving the names", () => {
  it("sends only the fields that came, trimmed, and answers the profile", async () => {
    patchMe.mockResolvedValue(me({ lastName: "Lie" }));
    const result = await saveNamesAction(
      form({ lastName: " Lie ", locale: "en" }),
    );
    expect(patchMe).toHaveBeenCalledExactlyOnceWith("token", {
      lastName: "Lie",
    });
    expect(result).toEqual({
      status: "saved",
      profile: {
        firstName: "Kari",
        lastName: "Lie",
        email: "kari@example.test",
        pictureUrl: null,
      },
    });
    expect(withAccessToken).toHaveBeenCalledWith(expect.any(Function), "en");
  });

  it("refuses a name that breaks the rule, without the API", async () => {
    expect(
      await saveNamesAction(form({ firstName: " ", lastName: "a\nb" })),
    ).toEqual({
      status: "refused",
      fieldErrors: { firstName: "required", lastName: "oneLine" },
    });
    expect(patchMe).not.toHaveBeenCalled();
  });

  it("sends nothing when no field came", async () => {
    expect(await saveNamesAction(form({ locale: "nb" }))).toEqual({
      status: "failed",
    });
    expect(patchMe).not.toHaveBeenCalled();
  });

  it.each([
    [new ApiError("conflict", { status: 409, code: "ACCOUNT_BUSY" }), "busy"],
    [new ApiError("server", { status: 500 }), "failed"],
    [
      new ApiError("validation", { status: 400, code: "VALIDATION_FAILED" }),
      "failed",
    ],
    [new ApiError("network"), "unknown"],
  ])("answers %s as %s", async (thrown, status) => {
    patchMe.mockRejectedValue(thrown);
    expect(await saveNamesAction(form({ firstName: "Ola" }))).toEqual({
      status,
    });
  });

  it("leaves a token the API does not take to withAccessToken", async () => {
    const gone = new ApiError("unauthorized", { status: 401 });
    patchMe.mockRejectedValue(gone);
    await expect(saveNamesAction(form({ firstName: "Ola" }))).rejects.toBe(
      gone,
    );
  });
});

describe("setting the picture", () => {
  it("sends the bytes as they are, with their type", async () => {
    const pictureUrl = link();
    putPicture.mockResolvedValue(me({ pictureUrl }));
    const file = png();
    const result = await uploadPictureAction(
      form({ picture: file, locale: "nb" }),
    );
    expect(result).toMatchObject({ status: "saved", profile: { pictureUrl } });
    const [token, picture] = putPicture.mock.lastCall!;
    expect(token).toBe("token");
    expect(picture.type).toBe("png");
    expect(picture.data).toEqual(new Uint8Array(await file.arrayBuffer()));
  });

  it("refuses what is not JPEG or PNG, without the API", async () => {
    const svg = new Blob(["<svg xmlns='http://www.w3.org/2000/svg'/>"]);
    expect(await uploadPictureAction(form({ picture: svg }))).toEqual({
      status: "refused",
      reason: "notJpegOrPng",
    });
    expect(await uploadPictureAction(form({ picture: "text" }))).toEqual({
      status: "refused",
      reason: "notJpegOrPng",
    });
    expect(putPicture).not.toHaveBeenCalled();
  });

  it("refuses more than the app sends, without the API", async () => {
    expect(
      await uploadPictureAction(form({ picture: png(maxPictureBytes + 1) })),
    ).toEqual({ status: "refused", reason: "tooLarge" });
    expect(putPicture).not.toHaveBeenCalled();
  });

  it.each([
    [
      new ApiError("validation", {
        status: 400,
        code: "VALIDATION_FAILED",
        reason: "UNREADABLE",
      }),
      { status: "refused", reason: "unreadable" },
    ],
    [
      new ApiError("server", { status: 503 }),
      { status: "refused", reason: "busy" },
    ],
    [
      new ApiError("conflict", { status: 409, code: "ACCOUNT_BUSY" }),
      { status: "refused", reason: "accountBusy" },
    ],
    [new ApiError("server", { status: 500 }), { status: "failed" }],
    [new ApiError("network"), { status: "unknown" }],
  ])("answers %s as %o", async (thrown, result) => {
    putPicture.mockRejectedValue(thrown);
    expect(await uploadPictureAction(form({ picture: png() }))).toEqual(result);
  });

  it("logs no signed link", async () => {
    putPicture.mockRejectedValue(new ApiError("server", { status: 500 }));
    await uploadPictureAction(form({ picture: png() }));
    expect(error).toHaveBeenCalledTimes(1);
    expect(inspect(error.mock.calls)).not.toMatch(/sig=|storage/);
  });
});

describe("removing the picture", () => {
  it.each([
    [undefined, "removed"],
    [new ApiError("conflict", { status: 409, code: "ACCOUNT_BUSY" }), "busy"],
    [new ApiError("server", { status: 500 }), "failed"],
    [new ApiError("network"), "unknown"],
  ])("with %s is %s", async (thrown, status) => {
    if (thrown) removePicture.mockRejectedValue(thrown);
    else removePicture.mockResolvedValue(undefined);
    expect(await removePictureAction("nb")).toEqual({ status });
  });
});

describe("reading the profile again", () => {
  it("answers the profile, or failed", async () => {
    getMe.mockResolvedValueOnce(me({ firstName: "Ola" }));
    expect(await readProfileAction("nb")).toMatchObject({
      status: "read",
      profile: { firstName: "Ola" },
    });
    getMe.mockRejectedValueOnce(new ApiError("network"));
    expect(await readProfileAction("nb")).toEqual({ status: "failed" });
  });
});

describe("saving the language", () => {
  it("patches the language alone, for the user's locale", async () => {
    patchMe.mockResolvedValue(me({ language: "en" }));
    expect(await saveLanguageAction("en")).toEqual({ status: "saved" });
    expect(patchMe).toHaveBeenCalledExactlyOnceWith("token", {
      language: "en",
    });
    expect(withAccessToken).toHaveBeenCalledWith(expect.any(Function), "en");
  });

  it("is not saved for a language the app does not have", async () => {
    expect(await saveLanguageAction("de")).toEqual({ status: "failed" });
    expect(patchMe).not.toHaveBeenCalled();
  });

  it("answers failed when the API does not take it", async () => {
    patchMe.mockRejectedValue(new ApiError("network"));
    expect(await saveLanguageAction("nb")).toEqual({ status: "failed" });
  });
});
