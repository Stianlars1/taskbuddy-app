// @vitest-environment node
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { deleteAccount, getMe, putPicture } from "./me";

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

it("sends a picture as its bytes, not as JSON, and waits for its decode", async () => {
  const timeout = vi.spyOn(AbortSignal, "timeout");
  const me = {
    firstName: "Kari",
    lastName: "Nordmann",
    email: "kari@example.test",
    language: "nb",
    timeZone: "Europe/Oslo",
    timeZoneMode: "AUTO",
    pictureUrl: "https://storage.example/p.jpg",
    pendingEmail: null,
  };
  fetchMock.mockResolvedValue(Response.json(me));
  const data = new Uint8Array([0xff, 0xd8, 0xff, 1, 2, 3]);
  await expect(
    putPicture("token", { data, type: "jpeg" }),
  ).resolves.toMatchObject({
    pictureUrl: me.pictureUrl,
  });
  expect(timeout).toHaveBeenCalledExactlyOnceWith(25_000);
  const [url, init] = fetchMock.mock.calls[0]!;
  expect(String(url)).toBe("http://localhost:8080/api/v2/me/picture");
  expect(init.method).toBe("PUT");
  expect(init.body).toBe(data);
  expect(new Headers(init.headers).get("content-type")).toBe("image/jpeg");
});

it("does not take a profile with a language the app does not have", async () => {
  fetchMock.mockResolvedValue(
    Response.json({
      firstName: "",
      lastName: "",
      email: "kari@example.test",
      language: "de",
      timeZone: "UTC",
      timeZoneMode: "AUTO",
      pictureUrl: null,
      pendingEmail: null,
    }),
  );
  await expect(getMe("token")).rejects.toMatchObject({
    kind: "invalid_response",
  });
});
