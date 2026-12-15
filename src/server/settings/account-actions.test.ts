// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

import { ApiError } from "../api/errors";

const changePassword = vi.fn();
const deleteAccount = vi.fn();
const signOutEverywhere = vi.fn();
const jar = new Map<string, string>();
const store = {
  get: (name: string) =>
    jar.has(name) ? { value: jar.get(name)! } : undefined,
  set: (name: string, value: string) => void jar.set(name, value),
};

vi.mock("next/headers", () => ({ cookies: async () => store }));
vi.mock("../api/me", () => ({ changePassword, deleteAccount }));
vi.mock("../api/auth", () => ({ signOutEverywhere }));
// The session is not what is tested here: the call gets a token, and a token
// the API does not take is withAccessToken's to send to sign-in.
vi.mock("../session/with-access-token", () => ({
  withAccessToken: (call: (token: string) => Promise<unknown>) => call("token"),
}));

const { changePasswordAction, deleteAccountAction, signOutEverywhereAction } =
  await import("./account-actions");

beforeEach(() => {
  changePassword.mockReset();
  deleteAccount.mockReset();
  signOutEverywhere.mockReset();
  jar.clear();
  vi.spyOn(console, "error").mockImplementation(() => {});
});

function form(values: Record<string, string>): FormData {
  const data = new FormData();
  for (const [name, value] of Object.entries(values)) data.set(name, value);
  return data;
}

const change = (values: Partial<Record<string, string>> = {}) =>
  form({
    currentPassword: "old-pass-1",
    newPassword: "new-pass-42",
    repeatPassword: "new-pass-42",
    locale: "nb",
    ...values,
  });

const apiError = (
  kind: ConstructorParameters<typeof ApiError>[0],
  status: number,
  code?: string,
  reason?: string,
) => new ApiError(kind, { status, code, reason });

/** A JWT-shaped token that expires in `seconds`. */
function token(seconds: number): string {
  const exp = Math.floor(Date.now() / 1000) + seconds;
  const payload = Buffer.from(JSON.stringify({ exp })).toString("base64url");
  return `e30.${payload}.sig`;
}

describe("changing the password", () => {
  it("sends both passwords, and keeps this browser in with the new pair", async () => {
    const pair = { accessToken: token(3600), refreshToken: token(86400) };
    changePassword.mockResolvedValue(pair);
    await expect(changePasswordAction(change())).resolves.toEqual({
      status: "saved",
    });
    expect(changePassword).toHaveBeenCalledExactlyOnceWith("token", {
      currentPassword: "old-pass-1",
      newPassword: "new-pass-42",
      repeatPassword: "new-pass-42",
    });
    expect(Object.fromEntries(jar)).toEqual({
      tb_access: pair.accessToken,
      tb_refresh: pair.refreshToken,
    });
  });

  it.each<[string, Record<string, string>, Record<string, string>]>([
    [
      "no current password",
      { currentPassword: "" },
      { currentPassword: "currentRequired" },
    ],
    [
      "a short one",
      { newPassword: "abc1", repeatPassword: "abc1" },
      { newPassword: "passwordTooShort" },
    ],
    [
      "one without a digit",
      { newPassword: "abcdefghij", repeatPassword: "abcdefghij" },
      { newPassword: "passwordTooSimple" },
    ],
    [
      "one over 72 bytes",
      {
        newPassword: `a1${"æ".repeat(36)}`,
        repeatPassword: `a1${"æ".repeat(36)}`,
      },
      { newPassword: "passwordTooLong" },
    ],
    [
      "the same one again",
      { newPassword: "old-pass-1", repeatPassword: "old-pass-1" },
      { newPassword: "unchanged" },
    ],
    [
      "a repeat that differs",
      { repeatPassword: "new-pass-43" },
      { repeatPassword: "repeatMismatch" },
    ],
  ])("refuses %s before asking the API", async (_, values, fieldErrors) => {
    await expect(changePasswordAction(change(values))).resolves.toEqual({
      status: "refused",
      fieldErrors,
    });
    expect(changePassword).not.toHaveBeenCalled();
    expect(jar.size).toBe(0);
  });

  it.each<[string, ApiError, Record<string, string>]>([
    [
      "a wrong current password",
      apiError("refused", 403, "INCORRECT_PASSWORD"),
      { currentPassword: "incorrect" },
    ],
    // A 401 would otherwise read as "session gone": the code decides.
    [
      "a wrong current password, whatever the status",
      apiError("unauthorized", 401, "INCORRECT_PASSWORD"),
      { currentPassword: "incorrect" },
    ],
    [
      "the same password",
      apiError("validation", 400, "PASSWORD_UNCHANGED"),
      { newPassword: "unchanged" },
    ],
    [
      "too short",
      apiError("validation", 400, "VALIDATION_FAILED", "TOO_SHORT"),
      { newPassword: "passwordTooShort" },
    ],
    [
      "too simple",
      apiError("validation", 400, "VALIDATION_FAILED", "TOO_SIMPLE"),
      { newPassword: "passwordTooSimple" },
    ],
    [
      "too long",
      apiError("validation", 400, "VALIDATION_FAILED", "TOO_LONG"),
      { newPassword: "passwordTooLong" },
    ],
    [
      "a rule the app does not know",
      apiError("validation", 400, "VALIDATION_FAILED", "INVALID"),
      { newPassword: "invalid" },
    ],
  ])(
    "maps the API's answer for %s to its field",
    async (_, error, fieldErrors) => {
      changePassword.mockRejectedValue(error);
      await expect(changePasswordAction(change())).resolves.toEqual({
        status: "refused",
        fieldErrors,
      });
      expect(jar.size).toBe(0);
    },
  );

  it.each<[string, ApiError]>([
    [
      "a body the API does not take",
      apiError("validation", 400, "VALIDATION_FAILED"),
    ],
    ["a server error", apiError("server", 500)],
    ["no answer", new ApiError("network")],
    ["a refusal without a code", apiError("refused", 403)],
  ])("fails, and changes nothing, on %s", async (_, error) => {
    changePassword.mockRejectedValue(error);
    await expect(changePasswordAction(change())).resolves.toEqual({
      status: "failed",
    });
    expect(jar.size).toBe(0);
  });

  it("leaves a missing session to withAccessToken", async () => {
    const gone = apiError("unauthorized", 401, "INVALID_TOKEN");
    changePassword.mockRejectedValue(gone);
    await expect(changePasswordAction(change())).rejects.toBe(gone);
  });

  it("throws what is not the API's", async () => {
    const bug = new TypeError("bug");
    changePassword.mockRejectedValue(bug);
    await expect(changePasswordAction(change())).rejects.toBe(bug);
  });
});

describe("signing out everywhere", () => {
  it("asks the API to end every session", async () => {
    signOutEverywhere.mockResolvedValue(undefined);
    await expect(signOutEverywhereAction("en")).resolves.toEqual({
      status: "done",
    });
    expect(signOutEverywhere).toHaveBeenCalledExactlyOnceWith("token");
  });

  it("fails when the API cannot", async () => {
    signOutEverywhere.mockRejectedValue(apiError("server", 500));
    await expect(signOutEverywhereAction("en")).resolves.toEqual({
      status: "failed",
    });
  });

  it("leaves a missing session to withAccessToken", async () => {
    const gone = apiError("unauthorized", 401);
    signOutEverywhere.mockRejectedValue(gone);
    await expect(signOutEverywhereAction("en")).rejects.toBe(gone);
  });
});

describe("deleting the account", () => {
  const remove = (password = "old-pass-1") =>
    deleteAccountAction(form({ password, locale: "en" }));

  it("sends the password, and says it is deleted", async () => {
    deleteAccount.mockResolvedValue(undefined);
    await expect(remove()).resolves.toEqual({ status: "deleted" });
    expect(deleteAccount).toHaveBeenCalledExactlyOnceWith(
      "token",
      "old-pass-1",
    );
  });

  it("asks for a password before it asks the API", async () => {
    await expect(remove("")).resolves.toEqual({ status: "required" });
    expect(deleteAccount).not.toHaveBeenCalled();
  });

  it.each<[string, ApiError, string]>([
    [
      "a wrong password",
      apiError("refused", 403, "INCORRECT_PASSWORD"),
      "incorrect",
    ],
    [
      "a wrong password with a 401",
      apiError("unauthorized", 401, "INCORRECT_PASSWORD"),
      "incorrect",
    ],
    [
      "an account another change holds",
      apiError("conflict", 409, "ACCOUNT_BUSY"),
      "busy",
    ],
    ["a server error", apiError("server", 500), "failed"],
    [
      "a body the API does not take",
      apiError("validation", 400, "VALIDATION_FAILED"),
      "failed",
    ],
  ])("answers %s", async (_, error, status) => {
    deleteAccount.mockRejectedValue(error);
    await expect(remove()).resolves.toEqual({ status });
  });

  it("leaves a missing session to withAccessToken", async () => {
    const gone = apiError("unauthorized", 401, "UNAUTHENTICATED");
    deleteAccount.mockRejectedValue(gone);
    await expect(remove()).rejects.toBe(gone);
  });
});
