import { describe, expect, it } from "vitest";

import { offsetMinutes, zoneCity, zoneOption, zoneOptions } from "./names";
import { keptValue, travelOffer } from "./travel";

// A winter's day and a summer's day: Oslo is UTC+1 and UTC+2, New York -5 and
// -4. On 2026-03-15 New York has moved its clocks and Oslo has not.
const winter = Date.UTC(2026, 0, 15, 12);
const summer = Date.UTC(2026, 6, 15, 12);
const march = Date.UTC(2026, 2, 15, 12);

describe("offsetMinutes", () => {
  it("is the zone's distance from UTC on that day", () => {
    expect(offsetMinutes("Europe/Oslo", winter)).toBe(60);
    expect(offsetMinutes("Europe/Oslo", summer)).toBe(120);
    expect(offsetMinutes("America/New_York", winter)).toBe(-300);
    expect(offsetMinutes("Asia/Kolkata", winter)).toBe(330);
    expect(offsetMinutes("Pacific/Kiritimati", winter)).toBe(840);
    expect(offsetMinutes("Pacific/Pago_Pago", winter)).toBe(-660);
    expect(offsetMinutes("UTC", summer)).toBe(0);
  });
});

describe("travelOffer", () => {
  const manual = {
    mode: "MANUAL" as const,
    zone: "Europe/Oslo",
    kept: null,
    at: winter,
  };

  it("offers the browser's zone when it counts another time than the pick", () => {
    expect(travelOffer({ ...manual, browser: "America/New_York" })).toBe(
      "America/New_York",
    );
  });

  it("offers nothing in AUTO: the zone is the browser's", () => {
    expect(
      travelOffer({ ...manual, mode: "AUTO", browser: "America/New_York" }),
    ).toBeNull();
  });

  it("offers nothing when the browser is in the picked zone, or says none", () => {
    expect(travelOffer({ ...manual, browser: "Europe/Oslo" })).toBeNull();
    expect(travelOffer({ ...manual, browser: null })).toBeNull();
  });

  it("offers nothing for a zone with the same time now (no day changes)", () => {
    expect(travelOffer({ ...manual, browser: "Europe/Stockholm" })).toBeNull();
    // ...until the two count different times: New York in March.
    expect(
      travelOffer({
        ...manual,
        zone: "America/New_York",
        browser: "America/Toronto",
        at: march,
      }),
    ).toBeNull();
    expect(
      travelOffer({
        ...manual,
        zone: "Europe/London",
        browser: "America/New_York",
        at: march,
      }),
    ).toBe("America/New_York");
  });

  it("offers nothing once the user kept the pick for this browser zone", () => {
    const kept = keptValue("Europe/Oslo", "America/New_York");
    expect(
      travelOffer({ ...manual, browser: "America/New_York", kept }),
    ).toBeNull();
    // Another trip, or another pick, asks again.
    expect(travelOffer({ ...manual, browser: "Asia/Tokyo", kept })).toBe(
      "Asia/Tokyo",
    );
    expect(
      travelOffer({
        ...manual,
        zone: "Europe/London",
        browser: "America/New_York",
        kept,
      }),
    ).toBe("America/New_York");
  });

  it("offers nothing for a zone this browser cannot count in", () => {
    expect(travelOffer({ ...manual, browser: "Mars/Olympus" })).toBeNull();
  });
});

describe("zone names", () => {
  it("shows a zone by its city", () => {
    expect(zoneCity("Europe/Oslo")).toBe("Oslo");
    expect(zoneCity("America/Argentina/Buenos_Aires")).toBe("Buenos Aires");
    expect(zoneCity("UTC")).toBe("UTC");
  });

  it("lists a zone with its region, offset and words to find it by", () => {
    const oslo = zoneOption("Europe/Oslo", "en", winter);
    expect(oslo).toMatchObject({
      id: "Europe/Oslo",
      city: "Oslo",
      region: "Europe",
      offset: "GMT+1",
    });
    expect(oslo.keywords).toContain("Central European Time");
    expect(zoneOption("Europe/Oslo", "nb", winter).keywords).toContain(
      "sentraleuropeisk tid",
    );
  });

  it("lists every zone the browser knows, and the one in use, by offset", () => {
    const options = zoneOptions("en", winter, ["Europe/Oslo"]);
    const ids = options.map((option) => option.id);
    expect(ids).toContain("Europe/Oslo");
    expect(ids).toContain("UTC");
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids.indexOf("Pacific/Pago_Pago")).toBeLessThan(
      ids.indexOf("America/New_York"),
    );
    expect(ids.indexOf("America/New_York")).toBeLessThan(
      ids.indexOf("Europe/Oslo"),
    );
    expect(ids.indexOf("Europe/Oslo")).toBeLessThan(
      ids.indexOf("Pacific/Kiritimati"),
    );
  });
});
