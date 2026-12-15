// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { userTimeZone } from "./user-zone";

const fetchMock = vi.fn<(url: URL, init: RequestInit) => Promise<Response>>();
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

const store = (cookies: Record<string, string>) => ({
  get: (name: string) =>
    name in cookies ? { value: cookies[name] ?? "" } : undefined,
});

describe("userTimeZone", () => {
  it("takes the browser's __Host- cookie over a plain one", async () => {
    // A plain one may come from another host of the domain (https only).
    expect(
      await userTimeZone(
        store({
          "__Host-tb_zone_browser": "Asia%2FTokyo",
          tb_zone_browser: "America%2FNew_York",
        }),
        undefined,
      ),
    ).toBe("Asia/Tokyo");
    expect(
      await userTimeZone(
        store({
          "__Host-tb_zone_browser": "Nowhere%2FLand",
          tb_zone_browser: "America%2FNew_York",
        }),
        undefined,
      ),
    ).toBe("Europe/Oslo");
    expect(
      await userTimeZone(store({ tb_zone_browser: "Asia%2FTokyo" }), undefined),
    ).toBe("Asia/Tokyo");
  });

  it("takes the saved zone without asking the API", async () => {
    expect(
      await userTimeZone(
        store({
          tb_zone: "MANUAL|Asia%2FTokyo|Europe%2FOslo",
          tb_zone_browser: "Europe%2FOslo",
        }),
        "token",
      ),
    ).toBe("Asia/Tokyo");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("asks the API when nothing is saved", async () => {
    fetchMock.mockResolvedValue(
      Response.json({ timeZone: "Asia/Tokyo", timeZoneMode: "MANUAL" }),
    );
    expect(
      await userTimeZone(store({ tb_zone_browser: "Europe%2FOslo" }), "token"),
    ).toBe("Asia/Tokyo");
    expect(new URL(fetchMock.mock.calls[0]![0]).pathname).toBe(
      "/api/v2/time-zone",
    );
  });

  it("uses the browser's zone when the API cannot answer", async () => {
    fetchMock.mockResolvedValue(new Response(null, { status: 503 }));
    expect(
      await userTimeZone(
        store({ tb_zone_browser: "America%2FNew_York" }),
        "token",
      ),
    ).toBe("America/New_York");
    expect(error).toHaveBeenCalledTimes(1);
    expect(String(error.mock.calls[0])).not.toContain("token");
    fetchMock.mockRejectedValue(new TypeError("fetch failed"));
    expect(await userTimeZone(store({}), "token")).toBe("Europe/Oslo");
  });

  it("does not ask without a session", async () => {
    expect(
      await userTimeZone(store({ tb_zone_browser: "UTC" }), undefined),
    ).toBe("UTC");
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
