// @vitest-environment node
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { answerSchema } from "@/lib/search/schema";

import { searchRoute } from "./search-route";

const fetchMock = vi.fn<(url: URL, init: RequestInit) => Promise<Response>>();
const token = "access-token-value";

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
  vi.stubEnv("API_BASE_URL", "http://localhost:8080");
  // 2026-12-10 in Oslo.
  vi.useFakeTimers({ now: Date.UTC(2026, 11, 10, 12), toFake: ["Date"] });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function request(
  body: string,
  headers: Record<string, string> = {},
  cookie: string | null = `tb_access=${token}`,
): NextRequest {
  return new NextRequest("http://localhost:3000/en/task-search", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "sec-fetch-site": "same-origin",
      ...(cookie ? { cookie } : {}),
      ...headers,
    },
    body,
  });
}

const ask = (q: unknown) => request(JSON.stringify({ q }));

/** The API's answers, by path: the search, the user's zone and the boards list. */
function api(
  search: Response,
  boards?: Response,
  zone = { timeZone: "Europe/Oslo", timeZoneMode: "AUTO" },
) {
  fetchMock.mockImplementation(async (url) =>
    new URL(url).pathname === "/api/v2/search"
      ? search
      : new URL(url).pathname === "/api/v2/time-zone"
        ? Response.json(zone)
        : (boards ??
          Response.json([
            {
              id: 3,
              name: "Launch",
              isDefault: true,
              taskCount: 4,
              visibleTaskCount: 4,
            },
            {
              id: 9,
              name: "Cabin",
              isDefault: false,
              taskCount: 1,
              visibleTaskCount: 1,
            },
          ])),
  );
}

async function read(response: Response) {
  return {
    status: response.status,
    body: answerSchema.parse(await response.json()),
  };
}

describe("searchRoute", () => {
  it("asks the API with the session's token and gives the hits with their boards' names", async () => {
    api(
      Response.json([
        {
          id: 42,
          title: "Forsikring for hytta",
          statusId: 2,
          boardIds: [3, 9],
          priority: "HIGH",
          dueDate: "2026-12-01",
          tags: [{ id: 5, name: "Hytta" }],
        },
        {
          id: 43,
          title: "Forside",
          statusId: 3,
          boardIds: [],
          priority: null,
          dueDate: "2026-12-01",
          tags: [],
        },
      ]),
    );
    const { status, body } = await read(
      await searchRoute(ask("  50% fors "), "nb"),
    );
    expect(status).toBe(200);
    expect(body).toEqual({
      status: "found",
      hits: [
        {
          id: 42,
          title: "Forsikring for hytta",
          status: "IN_PROGRESS",
          boards: [
            { id: 3, name: "Launch" },
            { id: 9, name: "Cabin" },
          ],
          priority: "HIGH",
          due: { label: "1. des", state: "overdue" },
          tags: [{ id: 5, name: "Hytta" }],
        },
        {
          id: 43,
          title: "Forside",
          status: "COMPLETED",
          boards: [],
          priority: null,
          // A done task is never late.
          due: { label: "1. des", state: "done" },
          tags: [],
        },
      ],
    });
    const searchCall = fetchMock.mock.calls.find(
      ([url]) => new URL(url).pathname === "/api/v2/search",
    );
    expect(searchCall).toBeDefined();
    const [url, init] = searchCall!;
    // Trimmed, and encoded: the % is the query's, not the address's.
    expect(new URL(url).search).toBe("?q=50%25+fors");
    expect(new URL(url).searchParams.get("q")).toBe("50% fors");
    expect(new Headers(init.headers).get("authorization")).toBe(
      `Bearer ${token}`,
    );
  });

  it("gives found with no hits for an empty answer", async () => {
    api(Response.json([]));
    expect(await read(await searchRoute(ask("zebra"), "en"))).toEqual({
      status: 200,
      body: { status: "found", hits: [] },
    });
  });

  it.each([
    [429, "SEARCH_BUSY", 429, "busy"],
    [503, "SEARCH_UNAVAILABLE", 503, "unavailable"],
    [404, "NOT_FOUND", 502, "failed"],
    [500, "INTERNAL_ERROR", 502, "failed"],
  ])(
    "turns the API's %i %s into %i %s",
    async (apiStatus, code, status, kind) => {
      vi.spyOn(console, "error").mockImplementation(() => {});
      api(
        Response.json(
          { success: false, code, message: code, data: null },
          { status: apiStatus },
        ),
      );
      expect(await read(await searchRoute(ask("secret words"), "en"))).toEqual({
        status,
        body: { status: kind },
      });
    },
  );

  it("logs a failure without the query or the token", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    api(new Response("oops", { status: 500 }));
    await searchRoute(ask("secret words"), "en");
    const logged = JSON.stringify(log.mock.calls);
    expect(logged).toContain("Search failed.");
    expect(logged).not.toContain("secret");
    expect(logged).not.toContain(token);
  });

  it("fails when the boards cannot be read, and says signed out for a token the API refuses", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    api(Response.json([]), new Response("", { status: 500 }));
    expect((await searchRoute(ask("x"), "en")).status).toBe(502);

    api(
      Response.json(
        { success: false, code: "UNAUTHORIZED", message: "x", data: null },
        { status: 401 },
      ),
    );
    expect(await read(await searchRoute(ask("x"), "en"))).toEqual({
      status: 401,
      body: { status: "signedOut" },
    });
  });

  it("says signed out without a session, and asks nothing", async () => {
    const response = await searchRoute(
      request(JSON.stringify({ q: "x" }), {}, null),
      "en",
    );
    expect(await read(response)).toEqual({
      status: 401,
      body: { status: "signedOut" },
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each([
    ["no query", JSON.stringify({})],
    ["white space", JSON.stringify({ q: "   " })],
    ["a number", JSON.stringify({ q: 5 })],
    ["another field", JSON.stringify({ q: "x", limit: 50 })],
    ["101 characters", JSON.stringify({ q: "a".repeat(101) })],
    ["a tab", JSON.stringify({ q: "a\tb" })],
    ["not JSON", "q=x"],
  ])("refuses %s with 400, and asks nothing", async (_, body) => {
    const response = await searchRoute(request(body), "en");
    expect(await read(response)).toEqual({
      status: 400,
      body: { status: "invalid" },
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("refuses a body that is not JSON by its type, and one that is too long", async () => {
    const form = request("q=x", { "content-type": "text/plain" });
    expect((await searchRoute(form, "en")).status).toBe(415);
    const long = request(JSON.stringify({ q: "a", pad: "x".repeat(4096) }));
    expect((await searchRoute(long, "en")).status).toBe(413);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("refuses a request another site made", async () => {
    const response = await searchRoute(
      request(JSON.stringify({ q: "x" }), { "sec-fetch-site": "cross-site" }),
      "en",
    );
    expect(response.status).toBe(403);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("is not signed out when only the renewal failed: the API is away", async () => {
    const renewable = request(
      JSON.stringify({ q: "x" }),
      {},
      "tb_refresh=refresh-token-value",
    );
    expect(await read(await searchRoute(renewable, "en"))).toEqual({
      status: 502,
      body: { status: "failed" },
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("answers under the app's locales only", async () => {
    const { status } = await read(await searchRoute(ask("x"), "_vercel"));
    expect(status).toBe(404);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("is never cached", async () => {
    api(Response.json([]));
    const response = await searchRoute(ask("x"), "en");
    expect(response.headers.get("cache-control")).toBe("no-store");
  });
});

describe("the day a due date is counted from", () => {
  // 12:00 UTC on 10 December is 02:00 on 11 December in Kiritimati.
  const dueTomorrowInOslo = () =>
    Response.json([
      {
        id: 42,
        title: "Forsikring",
        statusId: 2,
        boardIds: [],
        priority: null,
        dueDate: "2026-12-11",
        tags: [],
      },
    ]);
  const stateOf = async (response: Response) => {
    const { body } = await read(response);
    return body.status === "found" ? body.hits[0]?.due?.state : body.status;
  };
  const withCookies = (cookie: string) =>
    request(JSON.stringify({ q: "fors" }), {}, `tb_access=${token}; ${cookie}`);

  it("is the API's zone when none is saved: the browser's in AUTO", async () => {
    api(dueTomorrowInOslo());
    expect(await stateOf(await searchRoute(ask("fors"), "en"))).toBe(
      "thisWeek",
    );
    api(dueTomorrowInOslo());
    expect(
      await stateOf(
        await searchRoute(
          withCookies("tb_zone_browser=Pacific%2FKiritimati"),
          "en",
        ),
      ),
    ).toBe("today");
  });

  it("is a picked zone, also when the browser is elsewhere", async () => {
    api(dueTomorrowInOslo(), undefined, {
      timeZone: "Pacific/Kiritimati",
      timeZoneMode: "MANUAL",
    });
    expect(
      await stateOf(
        await searchRoute(withCookies("tb_zone_browser=Europe%2FOslo"), "en"),
      ),
    ).toBe("today");
  });

  it("is the saved zone, without asking the API", async () => {
    api(dueTomorrowInOslo());
    expect(
      await stateOf(
        await searchRoute(
          withCookies(
            "tb_zone=MANUAL|Pacific%2FKiritimati|Europe%2FOslo; tb_zone_browser=Europe%2FOslo",
          ),
          "en",
        ),
      ),
    ).toBe("today");
    expect(
      fetchMock.mock.calls.some(
        ([url]) => new URL(url).pathname === "/api/v2/time-zone",
      ),
    ).toBe(false);
  });
});
