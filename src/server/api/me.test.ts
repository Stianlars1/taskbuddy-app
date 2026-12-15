// @vitest-environment node
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { deleteAccount } from "./me";

const fetchMock = vi.fn<(url: URL, init: RequestInit) => Promise<Response>>();

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
  vi.stubEnv("API_BASE_URL", "http://localhost:8080");
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it("gives a deletion longer than the API's 10 s wait for a lock", async () => {
  const timeout = vi.spyOn(AbortSignal, "timeout");
  fetchMock.mockResolvedValue(new Response(null, { status: 204 }));
  await expect(deleteAccount("token", "password")).resolves.toBeUndefined();
  expect(timeout).toHaveBeenCalledExactlyOnceWith(25_000);
  const [url, init] = fetchMock.mock.calls[0]!;
  expect(String(url)).toBe("http://localhost:8080/api/v2/me");
  expect(init.method).toBe("DELETE");
});
