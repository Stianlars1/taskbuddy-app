import { type CalendarDay, todayIn } from "@/lib/date/calendar";

/**
 * Today, for the board, the panel, the search and the board's filter, in the
 * user's own time zone (`userTimeZone` in src/server/zone). It is worked out on
 * the server and passed to the browser, so both render the same day.
 */
export function boardToday(timeZone: string, now?: number): CalendarDay {
  return todayIn(timeZone, now);
}
