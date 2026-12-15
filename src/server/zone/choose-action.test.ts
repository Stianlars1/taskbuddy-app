// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

import { readSavedZone } from "@/lib/zone/zone";

import { ApiError } from "../api/errors";

const chooseTimeZone = vi.fn();
const getTimeZone = vi.fn();
const jar = new Map<string, string>();
const store = {
  get: (name: string) =>
    jar.has(name) ? { value: jar.get(name)! } : undefined,
  set: (name: string, value: string) => void jar.set(name, value),
};

vi.mock("next/headers", () => ({ cookies: async () => store }));
vi.mock("../api/time-zone", () => ({ chooseTimeZone, getTimeZone }));
// The session is not what is tested here: the call gets a token.
vi.mock("../session/with-access-token", () => ({
  withAccessToken: (call: (token: string) => Promise<unknown>) => call("token"),
}));

const { chooseZoneAction } = await import("./choose-action");

const saved = () => readSavedZone(jar.get("tb_zone"));

beforeEach(() => {
  chooseTimeZone.mockReset();
  getTimeZone.mockReset();
  jar.clear();
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("choosing a zone", () => {
  it("saves a pick with the API and in the cookie the render reads", async () => {
    jar.set("tb_zone_browser", encodeURIComponent("Pacific/Pago_Pago"));
    chooseTimeZone.mockResolvedValue({
      timeZone: "Pacific/Kiritimati",
      timeZoneMode: "MANUAL",
    });
    await expect(
      chooseZoneAction({ mode: "MANUAL", zone: "Pacific/Kiritimati" }, "nb"),
    ).resolves.toEqual({
      status: "saved",
      zone: "Pacific/Kiritimati",
      mode: "MANUAL",
    });
    expect(chooseTimeZone).toHaveBeenCalledExactlyOnceWith(
      "token",
      "MANUAL",
      "Pacific/Kiritimati",
    );
    expect(saved()).toEqual({
      mode: "MANUAL",
      zone: "Pacific/Kiritimati",
      browser: "Pacific/Pago_Pago",
    });
  });

  it("goes back to AUTO with the browser's zone", async () => {
    chooseTimeZone.mockResolvedValue({
      timeZone: "Pacific/Pago_Pago",
      timeZoneMode: "AUTO",
    });
    await expect(
      chooseZoneAction({ mode: "AUTO", zone: "Pacific/Pago_Pago" }, "en"),
    ).resolves.toEqual({
      status: "saved",
      zone: "Pacific/Pago_Pago",
      mode: "AUTO",
    });
    expect(chooseTimeZone).toHaveBeenCalledWith(
      "token",
      "AUTO",
      "Pacific/Pago_Pago",
    );
    expect(saved()).toEqual({
      mode: "AUTO",
      zone: "Pacific/Pago_Pago",
      browser: "Pacific/Pago_Pago",
    });
  });

  it.each([
    ["an offset", { mode: "MANUAL", zone: "+01:00" }],
    ["no zone", { mode: "MANUAL", zone: "Mars/Olympus" }],
    ["another mode", { mode: "BROWSER", zone: "Europe/Oslo" }],
    ["another field", { mode: "AUTO", zone: "Europe/Oslo", user: 2 }],
  ])("refuses %s without asking the API", async (_, input) => {
    await expect(chooseZoneAction(input as never, "nb")).resolves.toEqual({
      status: "invalid",
    });
    expect(chooseTimeZone).not.toHaveBeenCalled();
    expect(jar.size).toBe(0);
  });

  it("changes nothing for a zone the API does not know", async () => {
    chooseTimeZone.mockRejectedValue(
      new ApiError("validation", { status: 400 }),
    );
    await expect(
      chooseZoneAction({ mode: "MANUAL", zone: "Europe/Kyiv" }, "nb"),
    ).resolves.toEqual({ status: "invalid" });
    expect(jar.size).toBe(0);
  });

  it("goes back to AUTO in a browser zone the API does not know, as the report does", async () => {
    // The API's zones are the JVM's: a newer one of the browser's is refused.
    // AUTO is saved with the zone the API has, and the days are counted in
    // the browser's zone, which this server knows (as in the zone route).
    chooseTimeZone.mockImplementation(
      async (_token: string, mode: string, zone: string) => {
        if (zone === "Pacific/Kanton") {
          throw new ApiError("validation", { status: 400 });
        }
        return { timeZone: zone, timeZoneMode: mode };
      },
    );
    getTimeZone.mockResolvedValue({
      timeZone: "Pacific/Kiritimati",
      timeZoneMode: "MANUAL",
    });
    await expect(
      chooseZoneAction({ mode: "AUTO", zone: "Pacific/Kanton" }, "en"),
    ).resolves.toEqual({
      status: "saved",
      zone: "Pacific/Kanton",
      mode: "AUTO",
    });
    expect(chooseTimeZone).toHaveBeenLastCalledWith(
      "token",
      "AUTO",
      "Pacific/Kiritimati",
    );
    expect(saved()).toEqual({
      mode: "AUTO",
      zone: "Pacific/Kanton",
      browser: "Pacific/Kanton",
    });
  });

  it("changes nothing when AUTO in an unknown zone cannot be saved either", async () => {
    chooseTimeZone.mockRejectedValue(
      new ApiError("validation", { status: 400 }),
    );
    getTimeZone.mockRejectedValue(new ApiError("network"));
    await expect(
      chooseZoneAction({ mode: "AUTO", zone: "Pacific/Kanton" }, "en"),
    ).resolves.toEqual({ status: "failed" });
    expect(jar.size).toBe(0);
  });

  it("changes nothing when the API is away, or answers a zone it cannot count in", async () => {
    chooseTimeZone.mockRejectedValue(new ApiError("network"));
    await expect(
      chooseZoneAction({ mode: "MANUAL", zone: "Europe/Oslo" }, "nb"),
    ).resolves.toEqual({ status: "failed" });
    chooseTimeZone.mockResolvedValue({
      timeZone: "Not/A_Zone",
      timeZoneMode: "MANUAL",
    });
    await expect(
      chooseZoneAction({ mode: "MANUAL", zone: "Europe/Oslo" }, "nb"),
    ).resolves.toEqual({ status: "failed" });
    expect(jar.size).toBe(0);
  });

  it("leaves a refused token to the session's rules (sign-in)", async () => {
    const refused = new ApiError("unauthorized", { status: 401 });
    chooseTimeZone.mockRejectedValue(refused);
    await expect(
      chooseZoneAction({ mode: "MANUAL", zone: "Europe/Oslo" }, "nb"),
    ).rejects.toBe(refused);
  });
});
