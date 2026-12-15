import "server-only";

import { cookies } from "next/headers";
import { cache } from "react";

import { resolveZone, type ZoneAnswer } from "@/lib/zone/zone";

import { getTimeZone } from "../api/time-zone";
import { type CookieReader, readSession } from "../session/cookies";
import { readZoneCookies } from "./cookies";

/**
 * The time zone "today" is counted in for this request (`resolveZone`). Asks
 * the API only when no zone is saved in a cookie: the first page of a session,
 * before the browser's report has saved one. When the API cannot answer, the
 * browser's zone is used: a day is not worth a failed page.
 */
export async function userTimeZone(
  store: CookieReader,
  accessToken: string | undefined,
): Promise<string> {
  const { saved, browser } = readZoneCookies(store);
  let stored: ZoneAnswer | null = null;
  if (!saved && accessToken) {
    try {
      stored = await getTimeZone(accessToken);
    } catch (error) {
      // The error names the kind and the HTTP status, not the token.
      console.error("Reading the user's time zone failed.", error);
    }
  }
  return resolveZone({ saved, browser, stored });
}

/** `userTimeZone` for a page: once per request. Reads cookies (inside <Suspense>). */
export const currentTimeZone = cache(async (): Promise<string> => {
  const store = await cookies();
  return userTimeZone(store, readSession(store).accessToken);
});
