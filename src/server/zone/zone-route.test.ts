// @vitest-environment node
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { zoneAnswerSchema } from "@/lib/zone/answer";

import { zoneRoute } from "./zone-route";

const fetchMock = vi.fn<(url: URL, init: RequestInit) => Promise<Response>>();
const token = "access-token-value";
const error = vi.fn();

beforeEach(() => {
  fetchMock.mockReset();
  error.mockReset();
  vi.stubGlobal("fetch", fetchMock);
  vi.stubEnv("API_BASE_URL", "http://localhost:8080");
  vi.spyOn(console, "error").mockImplementation(error);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function request(
  body: string,
  {
    headers = {},
    cookie = `tb_access=${token}`,
  }: { headers?: Record<string, string>; cookie?: string | null } = {},
): NextRequest {
  return new NextRequest("http://localhost:3000/en/time-zone", {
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

const report = (timeZone: unknown, cookie?: string | null) =>
  request(JSON.stringify({ timeZone }), { cookie });

type Answer = { status: number; body?: unknown };

/** The API's answers by method and path; anything else is a 500. */
function api(answers: Record<string, Answer>) {
  fetchMock.mockImplementation(async (url, init) => {
    const key = `${init.method ?? "GET"} ${new URL(url).pathname}`;
    const found = answers[key];
    if (!found) return new Response(null, { status: 500 });
    return found.body === undefined
      ? new Response(null, { status: found.status })
      : Response.json(found.body, { status: found.status });
  });
}

const zone = (timeZone: string, timeZoneMode: "AUTO" | "MANUAL") => ({
  status: 200,
  body: { timeZone, timeZoneMode },
});

async function read(response: Response) {
  return {
    status: response.status,
    body: zoneAnswerSchema.parse(await response.json()),
    saved: response.headers
      .getSetCookie()
      .find((line) => line.startsWith("tb_zone=")),
  };
}

const calls = () =>
  fetchMock.mock.calls.map(([url, init]) => ({
    to: `${init.method ?? "GET"} ${new URL(url).pathname}`,
    body: init.body,
    auth: new Headers(init.headers).get("authorization"),
  }));

describe("zoneRoute", () => {
  it("reports the browser's zone and saves the API's answer", async () => {
    api({ "PUT /api/v2/time-zone/browser": zone("America/New_York", "AUTO") });
    const { status, body, saved } = await read(
      await zoneRoute(report("America/New_York", `tb_access=${token}`), "en"),
    );
    expect(status).toBe(200);
    expect(calls()).toEqual([
      {
        to: "PUT /api/v2/time-zone/browser",
        body: JSON.stringify({ timeZone: "America/New_York" }),
        auth: `Bearer ${token}`,
      },
    ]);
    expect(body).toEqual({
      status: "saved",
      zone: "America/New_York",
      mode: "AUTO",
    });
    expect(saved).toMatch(
      /^tb_zone=AUTO%7CAmerica%252FNew_York%7CAmerica%252FNew_York; Path=\/; Expires=[^;]+; Max-Age=2592000; HttpOnly; SameSite=lax$/,
    );
  });

  it("answers the zone in use, not what the request's cookies say", async () => {
    // Another report saved Oslo since this page was rendered: the answer is
    // the zone in use, and the page compares it with its own.
    api({ "PUT /api/v2/time-zone/browser": zone("Europe/Oslo", "AUTO") });
    expect(
      (
        await read(
          await zoneRoute(
            report(
              "Europe/Oslo",
              `tb_access=${token}; tb_zone_browser=Europe%2FOslo; tb_zone=AUTO|Europe%2FOslo|Europe%2FOslo`,
            ),
            "en",
          ),
        )
      ).body,
    ).toEqual({ status: "saved", zone: "Europe/Oslo", mode: "AUTO" });
  });

  it("keeps a picked zone, and answers it", async () => {
    api({ "PUT /api/v2/time-zone/browser": zone("Asia/Tokyo", "MANUAL") });
    const { body, saved } = await read(
      await zoneRoute(
        report(
          "Europe/Oslo",
          `tb_access=${token}; tb_zone_browser=Europe%2FOslo; tb_zone=AUTO|Europe%2FOslo|Europe%2FOslo`,
        ),
        "en",
      ),
    );
    expect(body).toEqual({
      status: "saved",
      zone: "Asia/Tokyo",
      mode: "MANUAL",
    });
    expect(saved).toContain(
      "tb_zone=MANUAL%7CAsia%252FTokyo%7CEurope%252FOslo;",
    );
  });

  it("keeps a picked zone when the API does not know the browser's", async () => {
    api({
      "PUT /api/v2/time-zone/browser": {
        status: 400,
        body: { code: "VALIDATION_FAILED", message: "Validation failed" },
      },
      "GET /api/v2/time-zone": zone("Europe/Oslo", "MANUAL"),
    });
    const { status, body, saved } = await read(
      await zoneRoute(
        report(
          "America/Ciudad_Juarez",
          `tb_access=${token}; tb_zone_browser=America%2FCiudad_Juarez`,
        ),
        "en",
      ),
    );
    expect(status).toBe(200);
    expect(calls().map(({ to }) => to)).toEqual([
      "PUT /api/v2/time-zone/browser",
      "GET /api/v2/time-zone",
    ]);
    // The picked zone, not the browser's.
    expect(body).toEqual({
      status: "saved",
      zone: "Europe/Oslo",
      mode: "MANUAL",
    });
    expect(saved).toContain(
      "tb_zone=MANUAL%7CEurope%252FOslo%7CAmerica%252FCiudad_Juarez;",
    );
  });

  it("counts in the browser's zone, in AUTO, when the API does not know it", async () => {
    // The real API answers "UTC" in AUTO before any report: a placeholder,
    // not a zone the user is in.
    api({
      "PUT /api/v2/time-zone/browser": {
        status: 400,
        body: { code: "VALIDATION_FAILED", message: "Validation failed" },
      },
      "GET /api/v2/time-zone": zone("UTC", "AUTO"),
    });
    const { status, body, saved } = await read(
      await zoneRoute(report("America/Ciudad_Juarez"), "en"),
    );
    expect(status).toBe(200);
    expect(calls().map(({ to }) => to)).toEqual([
      "PUT /api/v2/time-zone/browser",
      "GET /api/v2/time-zone",
    ]);
    expect(body).toEqual({
      status: "saved",
      zone: "America/Ciudad_Juarez",
      mode: "AUTO",
    });
    expect(saved).toContain(
      "tb_zone=AUTO%7CAmerica%252FCiudad_Juarez%7CAmerica%252FCiudad_Juarez;",
    );
  });

  it("fails, saving nothing, when the fallback fails too", async () => {
    api({
      "PUT /api/v2/time-zone/browser": { status: 400 },
      "GET /api/v2/time-zone": { status: 503 },
    });
    const { status, body, saved } = await read(
      await zoneRoute(report("Europe/Oslo"), "en"),
    );
    expect({ status, body, saved }).toEqual({
      status: 502,
      body: { status: "failed" },
      saved: undefined,
    });
    // Logged without the token.
    expect(error).toHaveBeenCalledTimes(1);
    expect(String(error.mock.calls[0])).not.toContain(token);
  });

  it("does not fall back on other errors", async () => {
    api({ "PUT /api/v2/time-zone/browser": { status: 500 } });
    expect(
      (await read(await zoneRoute(report("Europe/Oslo"), "en"))).body,
    ).toEqual({ status: "failed" });
    expect(calls()).toHaveLength(1);
  });

  it("says signed out for a token the API refuses, and without a session", async () => {
    api({ "PUT /api/v2/time-zone/browser": { status: 401 } });
    expect(await read(await zoneRoute(report("Europe/Oslo"), "en"))).toEqual({
      status: 401,
      body: { status: "signedOut" },
      saved: undefined,
    });
    fetchMock.mockClear();
    expect(
      (await read(await zoneRoute(report("Europe/Oslo", null), "en"))).body,
    ).toEqual({ status: "signedOut" });
    // Only a refresh token: the proxy could not refresh it.
    expect(
      (
        await read(
          await zoneRoute(report("Europe/Oslo", "tb_refresh=refresh"), "en"),
        )
      ).status,
    ).toBe(502);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("does not save a zone this server cannot count in", async () => {
    api({ "PUT /api/v2/time-zone/browser": zone("Nowhere/Land", "MANUAL") });
    expect(await read(await zoneRoute(report("Europe/Oslo"), "en"))).toEqual({
      status: 502,
      body: { status: "failed" },
      saved: undefined,
    });
  });

  it.each([
    ["an offset", JSON.stringify({ timeZone: "+01:00" })],
    ["an unknown zone", JSON.stringify({ timeZone: "Nowhere/Land" })],
    ["a number", JSON.stringify({ timeZone: 1 })],
    ["another field", JSON.stringify({ timeZone: "UTC", mode: "MANUAL" })],
    ["no JSON", "Europe/Oslo"],
    ["an empty body", ""],
  ])("refuses %s without asking the API", async (_, body) => {
    expect(await read(await zoneRoute(request(body), "en"))).toEqual({
      status: 400,
      body: { status: "invalid" },
      saved: undefined,
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("refuses a request from another site, one that is not JSON, and a long body", async () => {
    const cases: [NextRequest, number][] = [
      [
        request(JSON.stringify({ timeZone: "UTC" }), {
          headers: { "sec-fetch-site": "cross-site" },
        }),
        403,
      ],
      [
        request(JSON.stringify({ timeZone: "UTC" }), {
          headers: { "content-type": "text/plain" },
        }),
        415,
      ],
      [request(JSON.stringify({ timeZone: "x".repeat(300) })), 413],
    ];
    for (const [one, status] of cases) {
      expect((await zoneRoute(one, "en")).status).toBe(status);
    }
    expect((await zoneRoute(report("UTC"), "xx")).status).toBe(404);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
