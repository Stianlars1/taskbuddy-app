// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { signOut } from "./sign-out";

const fetchMock = vi.fn<typeof fetch>();
beforeEach(() => {
  vi.stubEnv("API_BASE_URL", "https://api.example.test");
  vi.stubGlobal("fetch", fetchMock);
  fetchMock.mockResolvedValue(new Response(null, { status: 204 }));
  // The failures below are logged, as they should be.
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  fetchMock.mockReset();
});

/** The cookies a signed-in browser sends. */
const signedIn = new Map([
  ["tb_access", { value: "access-token-value" }],
  ["tb_refresh", { value: "refresh-token-value" }],
]);

const here = "http://localhost:3210";

/** What a browser sends with a form on a page of the app. */
const fromThisApp = {
  host: "localhost:3210",
  origin: here,
  "sec-fetch-site": "same-origin",
};

async function post(
  headers: Record<string, string>,
  locale = "en",
  {
    cookies = signedIn,
    after,
  }: { cookies?: Map<string, { value: string }>; after?: unknown } = {},
) {
  const response = await signOut(
    { headers: new Headers(headers), cookies, after },
    locale,
  );
  return {
    status: response.status,
    location: response.headers.get("location"),
    cacheControl: response.headers.get("cache-control"),
    setCookie: response.headers.getSetCookie(),
  };
}

// The two session cookies, the zone saved for this user (src/server/zone) and
// a reset link's token.
const bothDeleted = [
  expect.stringMatching(
    /^tb_access=; Path=\/; Expires=Thu, 01 Jan 1970 00:00:00 GMT; Max-Age=0; HttpOnly; SameSite=lax$/,
  ),
  expect.stringMatching(
    /^tb_refresh=; Path=\/; Expires=Thu, 01 Jan 1970 00:00:00 GMT; Max-Age=0; HttpOnly; SameSite=lax$/,
  ),
  expect.stringMatching(
    /^tb_zone=; Path=\/; Expires=Thu, 01 Jan 1970 00:00:00 GMT; Max-Age=0; HttpOnly; SameSite=lax$/,
  ),
  // A reset link opened here (src/server/auth/reset-token.ts).
  expect.stringMatching(
    /^tb_reset=; Path=\/; Expires=Thu, 01 Jan 1970 00:00:00 GMT; Max-Age=0; HttpOnly; SameSite=lax$/,
  ),
];

describe("a post from a page of the app", () => {
  it.each(["en", "nb"])(
    "deletes both cookies and goes to sign-in in the language of the path, %s",
    async (locale) => {
      expect(await post(fromThisApp, locale)).toEqual({
        status: 303,
        location: `/${locale}/sign-in`,
        cacheControl: "no-store",
        setCookie: bothDeleted,
      });
    },
  );

  it.each<[string, Record<string, string>]>([
    [
      "a browser that says nothing about the site",
      { host: "localhost:3210", origin: here },
    ],
    [
      "a browser that will not name the origin",
      {
        host: "localhost:3210",
        origin: "null",
        "sec-fetch-site": "same-origin",
      },
    ],
    [
      "a browser that sends no origin",
      { host: "localhost:3210", "sec-fetch-site": "same-origin" },
    ],
    [
      "a proxy that names the host it was asked for",
      {
        host: "behind.example:3000",
        "x-forwarded-host": "app.taskbuddy.dev, behind.example:3000",
        origin: "https://app.taskbuddy.dev",
        "sec-fetch-site": "same-origin",
      },
    ],
  ])("is taken from %s", async (_, headers) => {
    expect(await post(headers)).toMatchObject({
      status: 303,
      setCookie: bothDeleted,
    });
  });
});

describe("a post from anywhere else", () => {
  it.each<[string, Record<string, string>]>([
    [
      "another site",
      {
        host: "localhost:3210",
        origin: "https://evil.example",
        "sec-fetch-site": "cross-site",
      },
    ],
    [
      "another site, by a browser that says nothing about the site",
      { host: "localhost:3210", origin: "https://evil.example" },
    ],
    [
      "another site, whatever the origin says",
      { ...fromThisApp, "sec-fetch-site": "cross-site" },
    ],
    [
      "another host under the same domain",
      {
        host: "app.taskbuddy.dev",
        origin: "https://app.taskbuddy.dev",
        "sec-fetch-site": "same-site",
      },
    ],
    ["no page at all", { ...fromThisApp, "sec-fetch-site": "none" }],
    [
      "another port",
      { host: "localhost:3210", origin: "http://localhost:4000" },
    ],
    [
      "a host that only ends like this one",
      { host: "localhost:3210", origin: "http://evil.localhost:3210" },
    ],
    [
      "the host behind the proxy, when the proxy names another",
      {
        host: "localhost:3210",
        "x-forwarded-host": "app.taskbuddy.dev",
        origin: here,
      },
    ],
    [
      "a sandboxed frame in an old browser",
      { host: "localhost:3210", origin: "null" },
    ],
    ["an origin that is no address", { host: "localhost:3210", origin: "x" }],
    ["a request without a host", { origin: here }],
    ["a request that says nothing", { host: "localhost:3210" }],
  ])("is refused, and changes no cookie: %s", async (_, headers) => {
    expect(await post(headers)).toEqual({
      status: 403,
      location: null,
      cacheControl: "no-store",
      setCookie: [],
    });
    // Nor asks the API to end anything.
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("the language in the path", () => {
  it.each(["de", "EN", "", "en/x", "//evil.example", "https://evil.example"])(
    "is one the app has, or there is no such address: %j",
    async (locale) => {
      expect(await post(fromThisApp, locale)).toEqual({
        status: 404,
        location: null,
        cacheControl: "no-store",
        setCookie: [],
      });
    },
  );
});

describe("the session at the API", () => {
  it("is ended with the refresh token, and no access token, before the cookies go", async () => {
    const answer = await post(fromThisApp);
    expect(fetchMock).toHaveBeenCalledOnce();
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(String(url)).toBe("https://api.example.test/api/v2/auth/sign-out");
    expect(init?.method).toBe("POST");
    expect(JSON.parse(String(init?.body))).toEqual({
      refreshToken: "refresh-token-value",
    });
    // An expired access token would make the API refuse the call.
    expect(new Headers(init?.headers).has("authorization")).toBe(false);
    expect(answer).toMatchObject({ status: 303, setCookie: bothDeleted });
  });

  it.each<[string, () => Promise<Response>]>([
    ["is not reachable", () => Promise.reject(new TypeError("fetch failed"))],
    ["fails", async () => new Response(null, { status: 500 })],
    ["refuses", async () => new Response(null, { status: 401 })],
  ])("still signs the user out here when the API %s", async (_, reply) => {
    fetchMock.mockImplementation(reply);
    expect(await post(fromThisApp)).toEqual({
      status: 303,
      location: "/en/sign-in",
      cacheControl: "no-store",
      setCookie: bothDeleted,
    });
  });

  it("is not asked about when there is no refresh token", async () => {
    const answer = await post(fromThisApp, "en", { cookies: new Map() });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(answer).toMatchObject({ status: 303, setCookie: bothDeleted });
  });

  it("waits 3 seconds at most", async () => {
    // Fake timers do not reach AbortSignal.timeout: its signal is this one,
    // aborted by hand as the timeout would.
    const expiry = new AbortController();
    const timeout = vi
      .spyOn(AbortSignal, "timeout")
      .mockReturnValue(expiry.signal);
    fetchMock.mockImplementation(
      (_url, init) =>
        new Promise((_resolve, reject) =>
          init?.signal?.addEventListener("abort", () =>
            reject(init.signal?.reason),
          ),
        ),
    );
    try {
      const pending = post(fromThisApp);
      await vi.waitFor(() => expect(fetchMock).toHaveBeenCalled());
      expect(timeout).toHaveBeenCalledExactlyOnceWith(3_000);
      expect(fetchMock.mock.calls[0]?.[1]?.signal).toBe(expiry.signal);
      expiry.abort(
        new DOMException("The operation timed out.", "TimeoutError"),
      );
      expect(await pending).toMatchObject({
        status: 303,
        setCookie: bothDeleted,
      });
    } finally {
      timeout.mockRestore();
    }
  });
});

describe("after the account is deleted", () => {
  it.each(["en", "nb"])(
    "sends to sign-in with the notice, %s",
    async (locale) => {
      expect(await post(fromThisApp, locale, { after: "deleted" })).toEqual({
        status: 303,
        location: `/${locale}/sign-in?notice=deleted`,
        cacheControl: "no-store",
        setCookie: bothDeleted,
      });
    },
  );

  it.each(["", "other", "Deleted", null])(
    "says nothing for anything else: %j",
    async (after) => {
      expect(await post(fromThisApp, "en", { after })).toMatchObject({
        location: "/en/sign-in",
      });
    },
  );
});
