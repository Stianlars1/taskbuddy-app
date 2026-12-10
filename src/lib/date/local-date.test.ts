import { describe, expect, it } from "vitest";

import { addDays } from "./calendar";
import { dayOfLocalDate, localDateOf } from "./local-date";

// These run in every time zone `npm run test:zones` names: what a picker gives
// must be the day the user clicked, wherever the browser is.

describe("the time zone of this run", () => {
  it("is the one TZ names, when it names one", () => {
    const zone = process.env.TZ;
    if (!zone) return;
    expect(Intl.DateTimeFormat().resolvedOptions().timeZone).toBe(zone);
  });
});

// Clock changes in Oslo, New York and elsewhere, a leap day, the year's ends and
// the first day the API takes.
const awkwardDays = [
  "1970-01-02",
  "2024-02-29",
  "2026-01-01",
  "2026-03-08",
  "2026-03-09",
  "2026-03-28",
  "2026-03-29",
  "2026-03-30",
  "2026-10-25",
  "2026-11-01",
  "2026-12-31",
  "2027-01-01",
  "2028-02-29",
  "2099-12-31",
];

describe("localDateOf", () => {
  it("gives the local start of the day", () => {
    for (const day of awkwardDays) {
      const date = localDateOf(day);
      expect(dayOfLocalDate(date)).toBe(day);
      // Midnight, or the hour a clock change put in its place.
      expect(date.getHours()).toBeLessThanOrEqual(1);
      expect(date.getMinutes()).toBe(0);
    }
  });

  it("reads the year in full", () => {
    expect(localDateOf("0099-05-01").getFullYear()).toBe(99);
  });

  it("refuses what is not a day", () => {
    expect(() => localDateOf("2026-1-2")).toThrow(RangeError);
    expect(() => localDateOf("")).toThrow(RangeError);
  });
});

describe("dayOfLocalDate", () => {
  it("gives the day back for every day from 1970-01-02 to 2100", () => {
    let day = "1970-01-02";
    let count = 0;
    while (day < "2100-01-01") {
      if (dayOfLocalDate(localDateOf(day)) !== day) {
        throw new Error(`${day} came back as another day.`);
      }
      day = addDays(day, 1);
      count += 1;
    }
    expect(count).toBe(47_481);
  });

  it("reads the local day of a time late in the evening", () => {
    // What a picker gives is local midnight; a later time is the same day.
    const date = localDateOf("2026-03-29");
    date.setHours(23, 59, 59, 999);
    expect(dayOfLocalDate(date)).toBe("2026-03-29");
  });
});
