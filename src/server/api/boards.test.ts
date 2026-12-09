// @vitest-environment node
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { getBoard } from "./boards";

const fetchMock = vi.fn<(url: URL, init: RequestInit) => Promise<Response>>();

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
  vi.stubEnv("API_BASE_URL", "http://localhost:8080");
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

it.each(["abc", "0", "1/../user", "7?x=1", ""])(
  "refuses the id %j itself, and asks the API nothing",
  async (id) => {
    await expect(getBoard("token", id)).rejects.toMatchObject({
      kind: "not_found",
    });
    expect(fetchMock).not.toHaveBeenCalled();
  },
);
