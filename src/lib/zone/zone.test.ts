import { describe, expect, it } from "vitest";

import {
  browserZoneCookie,
  secureBrowserZoneCookie,
  fallbackTimeZone,
  isTimeZone,
  readBrowserZone,
  readSavedZone,
  manualStart,
  resolveZone,
  savedZoneValue,
} from "./zone";

describe("isTimeZone", () => {
  it("takes the zone ids a browser reports", () => {
    for (const id of [
      "Europe/Oslo",
      "America/New_York",
      "UTC",
      "Pacific/Kiritimati",
      "America/Argentina/Buenos_Aires",
      "Etc/GMT-14",
    ]) {
      expect(isTimeZone(id), id).toBe(true);
    }
  });

  it("refuses offsets, unknown names, long text and anything else", () => {
    for (const id of [
      "",
      "+01:00",
      "-05:00",
      "Nowhere/Land",
      "Europe/Oslo;",
      "Europe/Oslo ",
      " Europe/Oslo",
      "Europe/Oslo|MANUAL",
      `Europe/${"x".repeat(60)}`,
    ]) {
      expect(isTimeZone(id), id).toBe(false);
    }
  });
});

describe("the saved zone's cookie", () => {
  it("reads back what it wrote", () => {
    const saved = {
      mode: "MANUAL" as const,
      zone: "Asia/Tokyo",
      browser: "Europe/Oslo",
    };
    expect(readSavedZone(savedZoneValue(saved))).toEqual(saved);
    const auto = {
      mode: "AUTO" as const,
      zone: "America/New_York",
      browser: "America/New_York",
    };
    expect(readSavedZone(savedZoneValue(auto))).toEqual(auto);
  });

  it("is nothing when it is not what the app writes", () => {
    for (const text of [
      undefined,
      "",
      "MANUAL",
      "MANUAL|Asia/Tokyo",
      "manual|Asia/Tokyo|Europe/Oslo",
      "OTHER|Asia/Tokyo|Europe/Oslo",
      "MANUAL|Nowhere/Land|Europe/Oslo",
      "MANUAL|Asia/Tokyo|Nowhere/Land",
      "MANUAL|Asia/Tokyo|Europe/Oslo|more",
      "MANUAL|%E0%A4%A|Europe/Oslo",
    ]) {
      expect(readSavedZone(text), String(text)).toBeNull();
    }
  });
});

describe("the browser's zone cookie", () => {
  it("is the zone it holds, or nothing", () => {
    expect(browserZoneCookie).toBe("tb_zone_browser");
    expect(secureBrowserZoneCookie).toBe("__Host-tb_zone_browser");
    expect(readBrowserZone("Europe%2FOslo")).toBe("Europe/Oslo");
    expect(readBrowserZone("Europe/Oslo")).toBe("Europe/Oslo");
    expect(readBrowserZone(undefined)).toBeNull();
    expect(readBrowserZone("")).toBeNull();
    expect(readBrowserZone("Nowhere%2FLand")).toBeNull();
    expect(readBrowserZone("%E0%A4%A")).toBeNull();
  });
});

describe("resolveZone", () => {
  const oslo = "Europe/Oslo";
  const newYork = "America/New_York";
  const tokyo = "Asia/Tokyo";

  it("takes a picked zone over the browser's", () => {
    expect(
      resolveZone({
        saved: { mode: "MANUAL", zone: tokyo, browser: oslo },
        browser: newYork,
        stored: null,
      }),
    ).toBe(tokyo);
  });

  it("follows the browser in AUTO, also before the API is told of a new zone", () => {
    expect(
      resolveZone({
        saved: { mode: "AUTO", zone: oslo, browser: oslo },
        browser: newYork,
        stored: null,
      }),
    ).toBe(newYork);
  });

  it("keeps the API's answer in AUTO for the browser zone it answered", () => {
    // The API did not know the browser's zone (400) and answered another.
    expect(
      resolveZone({
        saved: { mode: "AUTO", zone: oslo, browser: "America/Ciudad_Juarez" },
        browser: "America/Ciudad_Juarez",
        stored: null,
      }),
    ).toBe(oslo);
    expect(
      resolveZone({
        saved: { mode: "AUTO", zone: oslo, browser: newYork },
        browser: null,
        stored: null,
      }),
    ).toBe(oslo);
  });

  it("uses the API's stored zone when nothing is saved", () => {
    expect(
      resolveZone({
        saved: null,
        browser: newYork,
        stored: { timeZone: tokyo, timeZoneMode: "MANUAL" },
      }),
    ).toBe(tokyo);
    expect(
      resolveZone({
        saved: null,
        browser: newYork,
        stored: { timeZone: oslo, timeZoneMode: "AUTO" },
      }),
    ).toBe(newYork);
    expect(
      resolveZone({
        saved: null,
        browser: null,
        stored: { timeZone: tokyo, timeZoneMode: "AUTO" },
      }),
    ).toBe(tokyo);
  });

  it("does not take a stored zone it cannot use", () => {
    expect(
      resolveZone({
        saved: null,
        browser: newYork,
        stored: { timeZone: "Nowhere/Land", timeZoneMode: "MANUAL" },
      }),
    ).toBe(newYork);
  });

  it("falls back to the browser, then to the board's old zone", () => {
    expect(resolveZone({ saved: null, browser: newYork, stored: null })).toBe(
      newYork,
    );
    expect(resolveZone({ saved: null, browser: null, stored: null })).toBe(
      fallbackTimeZone,
    );
    expect(fallbackTimeZone).toBe("Europe/Oslo");
  });
});

describe("manualStart", () => {
  it("starts AUTO from the browser's zone, not the API's AUTO zone", () => {
    expect(
      manualStart({ mode: "AUTO", zone: "UTC" }, "Pacific/Pago_Pago"),
    ).toBe("Pacific/Pago_Pago");
    expect(manualStart({ mode: "AUTO", zone: "Europe/Oslo" }, null)).toBe(
      "Europe/Oslo",
    );
  });

  it("keeps a picked zone, and takes the browser's when nothing is known", () => {
    expect(
      manualStart(
        { mode: "MANUAL", zone: "Pacific/Kiritimati" },
        "Pacific/Pago_Pago",
      ),
    ).toBe("Pacific/Kiritimati");
    expect(manualStart(null, "Pacific/Pago_Pago")).toBe("Pacific/Pago_Pago");
    expect(manualStart(null, null)).toBeNull();
  });
});
