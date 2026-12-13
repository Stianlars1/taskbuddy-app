import type { CalendarDay } from "./calendar";

// A date picker (react-day-picker) works in `Date`s at local midnight: the day
// the user sees is the local day of that instant. These two turn such a `Date`
// into a calendar day and back, by the local parts only. Never through UTC:
// local midnight in Oslo is 23:00 UTC the day before.

const dayPattern = /^(\d{4})-(\d{2})-(\d{2})$/;

const pad = (value: number, length: number) =>
  String(value).padStart(length, "0");

/** The local day a picker's `Date` stands for, as "YYYY-MM-DD". */
export function dayOfLocalDate(date: Date): CalendarDay {
  return `${pad(date.getFullYear(), 4)}-${pad(date.getMonth() + 1, 2)}-${pad(date.getDate(), 2)}`;
}

/**
 * The day as a picker's `Date`: local midnight, or the first local time of the
 * day where a clock change skips midnight.
 */
export function localDateOf(day: CalendarDay): Date {
  const match = dayPattern.exec(day);
  if (!match) throw new RangeError("Not a calendar day.");
  // Year, month and day are set together: the constructor reads a year below
  // 100 as 19xx, and setting them one by one can overflow a short month.
  const date = new Date(0);
  date.setFullYear(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  date.setHours(0, 0, 0, 0);
  return date;
}
