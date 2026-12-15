import { describe, expect, it } from "vitest";

import {
  addDays,
  dueState,
  endOfWeek,
  formatDay,
  formatFullDay,
  formatLongDay,
  isCalendarDay,
  todayIn,
} from "./calendar";

describe("todayIn", () => {
  it("gives the day in the time zone, not in UTC", () => {
    // 23:30 UTC on 9 December is 00:30 on 10 December in Oslo.
    const lateEvening = Date.UTC(2026, 11, 9, 23, 30);
    expect(todayIn("Europe/Oslo", lateEvening)).toBe("2026-12-10");
    expect(todayIn("UTC", lateEvening)).toBe("2026-12-09");
  });
});

describe("isCalendarDay", () => {
  it("takes a real day in the API's form", () => {
    expect(isCalendarDay("2026-12-09")).toBe(true);
    expect(isCalendarDay("2028-02-29")).toBe(true);
  });

  it("refuses anything else", () => {
    for (const text of [
      "2026-02-30",
      "2027-02-29",
      "2026-13-01",
      "2026-12-9",
      "2026-12-09T00:00:00Z",
      "",
    ]) {
      expect(isCalendarDay(text), text).toBe(false);
    }
  });
});

describe("addDays and endOfWeek", () => {
  it("count across months and years", () => {
    expect(addDays("2026-12-30", 3)).toBe("2027-01-02");
    expect(addDays("2026-03-01", -1)).toBe("2026-02-28");
  });

  it("end the week on Sunday", () => {
    // Wednesday 9 December 2026.
    expect(endOfWeek("2026-12-09")).toBe("2026-12-13");
    expect(endOfWeek("2026-12-13")).toBe("2026-12-13");
    expect(endOfWeek("2026-12-14")).toBe("2026-12-20");
  });
});

describe("dueState", () => {
  const today = "2026-12-09";

  it("sorts a due date against today and the rest of the week", () => {
    expect(dueState("2026-12-08", today)).toBe("overdue");
    expect(dueState("2026-12-09", today)).toBe("today");
    expect(dueState("2026-12-13", today)).toBe("thisWeek");
    expect(dueState("2026-12-14", today)).toBe("later");
  });
});

describe("formatDay", () => {
  const today = "2026-12-09";

  it("writes the day and the month the way each language does", () => {
    expect(formatDay("2026-12-15", "nb", today)).toBe("15. des");
    expect(formatDay("2026-12-15", "en", today)).toBe("Dec 15");
  });

  it("adds the year when it is not this year", () => {
    expect(formatDay("2027-01-04", "nb", today)).toBe("4. jan. 2027");
    expect(formatDay("2027-01-04", "en", today)).toBe("Jan 4, 2027");
  });
});

describe("formatFullDay", () => {
  it("writes the day, the month and the year in each language", () => {
    expect(formatFullDay("2026-12-08", "nb")).toBe("8. des. 2026");
    expect(formatFullDay("2026-12-08", "en")).toBe("Dec 8, 2026");
  });

  it("does not move the day, in whatever zone the process runs", () => {
    // Midnight UTC is the day before in New York: formatted in UTC, it is not.
    expect(formatFullDay("2026-01-01", "en")).toBe("Jan 1, 2026");
    expect(formatFullDay("1970-01-02", "nb")).toBe("2. jan. 1970");
  });
});

describe("formatLongDay", () => {
  it("writes the month out, in each language, on the day itself", () => {
    expect(formatLongDay("2026-12-08", "nb")).toBe("8. desember 2026");
    expect(formatLongDay("2026-12-08", "en")).toBe("December 8, 2026");
    expect(formatLongDay("2026-01-01", "en")).toBe("January 1, 2026");
  });
});
