import { describe, expect, it } from "vitest";

import { boardToday } from "./time-zone";

/** An instant, "YYYY-MM-DDTHH:MM:SSZ". */
const at = (iso: string) => {
  const [y, mo, d, h, mi, sec] = iso.match(/\d+/g)!.map(Number);
  return Date.UTC(y!, mo! - 1, d, h, mi, sec);
};

describe("boardToday", () => {
  it("is the day in the user's zone, not the server's", () => {
    // 23:30 UTC on 14 December.
    const now = at("2026-12-14T23:30:00Z");
    expect(boardToday("Europe/Oslo", now)).toBe("2026-12-15");
    expect(boardToday("UTC", now)).toBe("2026-12-14");
    expect(boardToday("America/New_York", now)).toBe("2026-12-14");
    expect(boardToday("Pacific/Kiritimati", now)).toBe("2026-12-15");
  });

  it("gives Kiritimati and Pago Pago another day at any hour", () => {
    // UTC+14 and UTC-11: 25 hours apart, so never the same day.
    for (let hour = 0; hour < 24; hour += 1) {
      const now = Date.UTC(2026, 11, 15, hour, 30);
      expect(boardToday("Pacific/Kiritimati", now), String(hour)).not.toBe(
        boardToday("Pacific/Pago_Pago", now),
      );
    }
  });

  it("turns the day at local midnight across Oslo's clock changes", () => {
    // Spring forward (29 March 2026, 02:00 -> 03:00): midnight is 22:00 UTC the
    // day before, as in winter.
    expect(boardToday("Europe/Oslo", at("2026-03-28T22:59:59Z"))).toBe(
      "2026-03-28",
    );
    expect(boardToday("Europe/Oslo", at("2026-03-28T23:00:00Z"))).toBe(
      "2026-03-29",
    );
    // The first midnight in summer time is 22:00 UTC.
    expect(boardToday("Europe/Oslo", at("2026-03-29T21:59:59Z"))).toBe(
      "2026-03-29",
    );
    expect(boardToday("Europe/Oslo", at("2026-03-29T22:00:00Z"))).toBe(
      "2026-03-30",
    );
    // Fall back (25 October 2026, 03:00 -> 02:00): the day that has 25 hours.
    expect(boardToday("Europe/Oslo", at("2026-10-24T22:00:00Z"))).toBe(
      "2026-10-25",
    );
    expect(boardToday("Europe/Oslo", at("2026-10-25T22:59:59Z"))).toBe(
      "2026-10-25",
    );
    expect(boardToday("Europe/Oslo", at("2026-10-25T23:00:00Z"))).toBe(
      "2026-10-26",
    );
  });

  it("turns the day at local midnight across New York's clock changes", () => {
    // 8 March 2026 (EST -> EDT): midnight before is 05:00 UTC, after 04:00 UTC.
    expect(boardToday("America/New_York", at("2026-03-08T04:59:59Z"))).toBe(
      "2026-03-07",
    );
    expect(boardToday("America/New_York", at("2026-03-08T05:00:00Z"))).toBe(
      "2026-03-08",
    );
    expect(boardToday("America/New_York", at("2026-03-09T03:59:59Z"))).toBe(
      "2026-03-08",
    );
    expect(boardToday("America/New_York", at("2026-03-09T04:00:00Z"))).toBe(
      "2026-03-09",
    );
  });
});
