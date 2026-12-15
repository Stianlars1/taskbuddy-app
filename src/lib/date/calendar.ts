// Calendar days, written as the API writes them: "YYYY-MM-DD". A day is never
// turned into an instant, so it cannot move across a time zone. The one place
// where an instant becomes a day is `todayIn`, which names the time zone.

/** A day as the API writes it, "YYYY-MM-DD". */
export type CalendarDay = string;

const dayPattern = /^(\d{4})-(\d{2})-(\d{2})$/;
const dayInMs = 24 * 60 * 60 * 1000;

/** The day an instant falls on in a time zone ("Europe/Oslo"). */
export function todayIn(timeZone: string, now: number = Date.now()): string {
  // en-CA writes the parts in the API's order.
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const part = (type: string) => parts.find((one) => one.type === type)?.value;
  return `${part("year")}-${part("month")}-${part("day")}`;
}

/** Midnight UTC of the day: only for counting and for formatting in UTC. */
function utcOf(day: CalendarDay): number {
  const match = dayPattern.exec(day);
  if (!match) throw new RangeError("Not a calendar day.");
  return Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
}

function dayOf(utc: number): CalendarDay {
  return new Date(utc).toISOString().slice(0, 10);
}

/** True for a day that exists, written "YYYY-MM-DD". */
export function isCalendarDay(text: string): boolean {
  return dayPattern.test(text) && dayOf(utcOf(text)) === text;
}

export function addDays(day: CalendarDay, days: number): CalendarDay {
  return dayOf(utcOf(day) + days * dayInMs);
}

/** The Sunday of the day's week: a week starts on Monday. */
export function endOfWeek(day: CalendarDay): CalendarDay {
  // getUTCDay: 0 is Sunday.
  const weekday = new Date(utcOf(day)).getUTCDay();
  return addDays(day, (7 - weekday) % 7);
}

export type DueState = "overdue" | "today" | "thisWeek" | "later";

/** Where a due date stands against today. Days compare as text. */
export function dueState(due: CalendarDay, today: CalendarDay): DueState {
  if (due < today) return "overdue";
  if (due === today) return "today";
  return due <= endOfWeek(today) ? "thisWeek" : "later";
}

/**
 * The day as people write it: "15. des" or "Dec 15", with the year when it is
 * not this year's.
 */
export function formatDay(
  day: CalendarDay,
  locale: string,
  today: CalendarDay,
): string {
  const sameYear = day.slice(0, 4) === today.slice(0, 4);
  const text = new Intl.DateTimeFormat(locale, {
    timeZone: "UTC",
    day: "numeric",
    month: "short",
    year: sameYear ? undefined : "numeric",
  }).format(utcOf(day));
  // Norwegian ends the short month with a full stop, which the design leaves
  // out when nothing follows it.
  return sameYear ? text.replace(/\.$/, "") : text;
}

/** The whole day, the year always with it: "8. des. 2026" or "Dec 8, 2026". */
export function formatFullDay(day: CalendarDay, locale: string): string {
  return new Intl.DateTimeFormat(locale, {
    timeZone: "UTC",
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(utcOf(day));
}

/** The day with the month written out: "8. desember 2026", "December 8, 2026". */
export function formatLongDay(day: CalendarDay, locale: string): string {
  return new Intl.DateTimeFormat(locale, {
    timeZone: "UTC",
    dateStyle: "long",
  }).format(utcOf(day));
}
