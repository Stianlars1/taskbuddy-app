import { type CalendarDay, todayIn } from "@/lib/date/calendar";

/**
 * The time zone "today" is counted in for overdue and due this week. The API
 * keeps no time zone for a user yet, and the users are in Norway. It is the
 * server's day, passed to the browser, so both render the same.
 */
export const boardTimeZone = "Europe/Oslo";

/**
 * Today, for the board, the panel, the search and the board's filter: the one
 * place it is worked out, so that the user's own time zone can take over here.
 */
export function boardToday(now?: number): CalendarDay {
  return todayIn(boardTimeZone, now);
}
