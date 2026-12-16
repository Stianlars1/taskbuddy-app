// @vitest-environment node
import { randomUUID } from "node:crypto";
import { inspect } from "node:util";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { forgotPasswordAction, resetPasswordAction } from "./password-actions";

// A cookie store that keeps what is set, as `cookies()` in an action does.
const jar = vi.hoisted(() => {
  const values = new Map<string, string>();
  return {
    values,
    get: (name: string) => {
      const value = values.get(name);
      return value === undefined ? undefined : { name, value };
    },
    set: vi.fn((name: string, value: string, options: { maxAge: number }) => {
      if (options.maxAge === 0) values.delete(name);
      else values.set(name, value);
    }),
  };
});
vi.mock("next/headers", () => ({ cookies: async () => jar }));

const fetchMock =
  vi.fn<(url: URL | string, init: RequestInit) => Promise<Response>>();
const error = vi.spyOn(console, "error");

// Made per run: a written-out one looks like a key to the secret scanner.
const token = randomUUID();
const password = "new password 1";
const email = "ola@example.test";

beforeEach(() => {
  jar.values.clear();
  jar.set.mockClear();
  fetchMock.mockReset();
  error.mockReset();
  vi.stubGlobal("fetch", fetchMock);
  vi.stubEnv("API_BASE_URL", "https://api.example.test");
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

function form(fields: Record<string, string>): FormData {
  const data = new FormData();
  for (const [name, value] of Object.entries(fields)) data.set(name, value);
  return data;
}

const api = (body: BodyInit | null, init?: ResponseInit) =>
  fetchMock.mockResolvedValueOnce(new Response(body, init));
const apiError = (status: number, code: string) =>
  fetchMock.mockResolvedValueOnce(
    Response.json(
      { success: false, code, message: "A sentence.", data: null },
      { status },
    ),
  );
const apiDown = () => fetchMock.mockRejectedValueOnce(new TypeError("fetch"));

/** Every call to the API: its path and what was sent. */
const calls = () =>
  fetchMock.mock.calls.map(([url, init]) => ({
    path: new URL(String(url)).pathname,
    body: JSON.parse(String(init.body)) as unknown,
  }));

/** Where the action sends the visitor; fails when it answers instead. */
async function destination(result: Promise<unknown>): Promise<string> {
  const reason = await result.then(
    (state) => {
      throw new Error(`No redirect, but ${JSON.stringify(state)}`);
    },
    (thrown: unknown) => thrown as { digest?: string },
  );
  const [name, type, path] = reason.digest?.split(";") ?? [];
  if (name !== "NEXT_REDIRECT") throw reason;
  expect(type).toBe("replace");
  return path!;
}

/** What was logged, as it would be printed. */
const logged = () =>
  error.mock.calls.map((args) => args.map((arg) => inspect(arg)).join(" "));

describe("asking for a reset link", () => {
  const ask = (fields: Record<string, string> = {}) =>
    forgotPasswordAction({}, form({ email, locale: "en", ...fields }));

  it("asks the v2 API, and answers `done` with the address typed", async () => {
    api(null, { status: 204 });
    expect(await ask({ email: `  ${email} ` })).toEqual({
      done: true,
      values: { email: `  ${email} ` },
    });
    expect(calls()).toEqual([
      { path: "/api/v2/auth/forgot-password", body: { email } },
    ]);
  });

  it("answers the same for every address the API answers 204", async () => {
    api(null, { status: 204 });
    const known = await ask({ email: "known@example.test" });
    api(null, { status: 204 });
    const unknown = await ask({ email: "nobody@example.test" });
    expect({ ...known, values: undefined }).toEqual({
      ...unknown,
      values: undefined,
    });
  });

  it("checks the address before the API is asked", async () => {
    expect(await ask({ email: "ola@" })).toEqual({
      fieldErrors: { email: "emailInvalid" },
      values: { email: "ola@" },
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each([
    ["no answer", apiDown],
    ["a 500", () => api("", { status: 500 })],
    ["a 429", () => apiError(429, "TOO_MANY_REQUESTS")],
    ["a refused body", () => apiError(400, "VALIDATION_FAILED")],
    ["a 200 with a body it does not have", () => api("{}", { status: 200 })],
  ])("is a failure, and not a sent mail, after %s", async (_, answer) => {
    answer();
    expect(await ask()).toEqual({
      alert: { kind: "unavailable" },
      values: { email },
    });
    // The log names the fault, never the address.
    expect(logged().join("\n")).not.toContain(email);
  });
});

describe("choosing a new password with a reset link", () => {
  const cookieName = "tb_reset";
  const withLink = () => jar.values.set(cookieName, token);
  const choose = (fields: Record<string, string> = {}) =>
    resetPasswordAction(
      {},
      form({
        password,
        repeatPassword: password,
        locale: "nb",
        fromScript: "1",
        ...fields,
      }),
    );

  it("sends the token and the password to v1's reset, then goes to sign-in signed out", async () => {
    withLink();
    jar.values.set("tb_access", "access");
    jar.values.set("tb_refresh", "refresh");
    // The API's 200 is a sentence that says it is JSON.
    api("Your password has been successfully reset.", {
      status: 200,
      headers: { "content-type": "application/json" },
    });
    api(null, { status: 204 });

    expect(await choose()).toEqual({
      goTo: "/nb/sign-in?notice=password-reset",
    });
    expect(calls()).toEqual([
      {
        path: "/api/user/reset-password",
        body: { token, newPassword: password },
      },
      // This browser's own session, which may be another account's.
      { path: "/api/v2/auth/sign-out", body: { refreshToken: "refresh" } },
    ]);
    expect([...jar.values.keys()]).toEqual([]);
  });

  it("goes to sign-in with a redirect when the browser sent the form itself", async () => {
    withLink();
    api("", { status: 200 });
    const path = await destination(
      resetPasswordAction(
        {},
        form({ password, repeatPassword: password, locale: "en" }),
      ),
    );
    expect(path).toBe("/en/sign-in?notice=password-reset");
  });

  it("signs out here even when the API does not answer the sign-out", async () => {
    withLink();
    jar.values.set("tb_refresh", "refresh");
    api("", { status: 200 });
    apiDown();
    expect(await choose()).toEqual({
      goTo: "/nb/sign-in?notice=password-reset",
    });
    expect([...jar.values.keys()]).toEqual([]);
  });

  it("checks the rules and the repeat before the API is asked", async () => {
    withLink();
    expect(
      await choose({ password: "short1", repeatPassword: "other" }),
    ).toEqual({
      fieldErrors: {
        password: "passwordTooShort",
        repeatPassword: "repeatMismatch",
      },
    });
    expect(await choose({ password: "a".repeat(20) })).toEqual({
      fieldErrors: {
        password: "passwordTooSimple",
        repeatPassword: "repeatMismatch",
      },
    });
    expect(
      await choose({ password: `1${"æ".repeat(36)}`, repeatPassword: "" }),
    ).toEqual({
      fieldErrors: {
        password: "passwordTooLong",
        repeatPassword: "repeatMismatch",
      },
    });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(jar.values.get(cookieName)).toBe(token);
  });

  it("sends a link without a token back to the page that says so", async () => {
    expect(await choose()).toEqual({ goTo: "/nb/reset-password" });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("drops a token the API does not take, and goes back to the page", async () => {
    withLink();
    apiError(400, "INVALID_RESET_TOKEN");
    expect(await choose()).toEqual({ goTo: "/nb/reset-password" });
    expect(jar.values.has(cookieName)).toBe(false);
  });

  it("says when the password is the one the account has, and keeps the link", async () => {
    withLink();
    apiError(400, "PASSWORD_UNCHANGED");
    expect(await choose()).toEqual({
      fieldErrors: { password: "passwordUnchanged" },
    });
    expect(jar.values.get(cookieName)).toBe(token);
  });

  it.each([
    ["no answer", apiDown],
    ["a 500", () => api("", { status: 500 })],
    ["a 400 it has no name for", () => apiError(400, "VALIDATION_FAILED")],
    ["a 403", () => api("", { status: 403 })],
  ])("is a failure after %s, and keeps the link", async (_, answer) => {
    withLink();
    answer();
    expect(await choose()).toEqual({ alert: { kind: "unavailable" } });
    expect(jar.values.get(cookieName)).toBe(token);
    // Never the token or the password in the log.
    expect(logged().join("\n")).not.toMatch(new RegExp(`${token}|${password}`));
  });

  it("takes the default locale for one it does not have", async () => {
    expect(await choose({ locale: "//evil.example" })).toEqual({
      goTo: "/en/reset-password",
    });
  });

  it("never answers with the token", async () => {
    withLink();
    apiError(400, "PASSWORD_UNCHANGED");
    expect(JSON.stringify(await choose())).not.toContain(token);
  });
});
