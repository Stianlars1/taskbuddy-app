"use server";

import { hasLocale } from "next-intl";
import { cookies } from "next/headers";
import { z } from "zod";

import { routing } from "@/i18n/routing";
import {
  isTimeZone,
  resolveZone,
  type SavedZone,
  type ZoneMode,
} from "@/lib/zone/zone";

import { isApiError } from "../api/errors";
import { chooseTimeZone, getTimeZone } from "../api/time-zone";
import { withAccessToken } from "../session/with-access-token";
import { readZoneCookies, writeSavedZone } from "./cookies";

// The user's choice of time zone, from Settings and from the travel notice.
// Anyone can call this with anything: the input is checked here, and the API
// checks the zone again. A server action and not the report's route: the
// cookie it sets is meant to render the page again, at once, so that the day
// it shows is the new zone's.

const inputSchema = z.strictObject({
  mode: z.enum(["AUTO", "MANUAL"]),
  /** MANUAL: the zone picked. AUTO: the browser's zone, which AUTO follows. */
  zone: z.string(),
});

export type ZoneChoiceInput = z.input<typeof inputSchema>;

/**
 * - `saved`: the API has the choice; `zone` is the zone the user's days are
 *   counted in from now on, and the page is rendered again in it.
 * - `invalid`: not a zone, or one the API does not know; nothing changed.
 * - `failed`: nothing changed, as far as the page can tell (the API away).
 */
export type ZoneChoiceResult =
  | { status: "saved"; zone: string; mode: ZoneMode }
  | { status: "invalid" | "failed" };

/** A token the API does not take goes on to withAccessToken: sign-in. */
function failed(error: unknown): ZoneChoiceResult {
  if (!isApiError(error) || error.kind === "unauthorized") throw error;
  // The error names the kind and the status, not the request or token.
  console.error("Choosing the time zone failed.", error);
  return { status: "failed" };
}

/**
 * Saves the choice with the API (`PUT /api/v2/time-zone`) and its answer in
 * the zone cookie, which the render reads. A missing session ends in sign-in.
 */
export async function chooseZoneAction(
  input: ZoneChoiceInput,
  locale: string,
): Promise<ZoneChoiceResult> {
  const parsed = inputSchema.safeParse(input);
  if (!parsed.success || !isTimeZone(parsed.data.zone)) {
    return { status: "invalid" };
  }
  const { mode, zone } = parsed.data;

  return withAccessToken(
    async (token): Promise<ZoneChoiceResult> => {
      let answer;
      try {
        answer = await chooseTimeZone(token, mode, zone);
      } catch (error) {
        if (!isApiError(error) || error.kind !== "validation") {
          return failed(error);
        }
        if (mode === "MANUAL") return { status: "invalid" };
        // AUTO in a browser zone this server knows and the API (the JVM's
        // zones) does not: AUTO is saved with the zone the API has, and the
        // days are counted in the browser's zone, as the report's route does.
        try {
          const stored = await getTimeZone(token);
          await chooseTimeZone(token, "AUTO", stored.timeZone);
        } catch (second) {
          return failed(second);
        }
        answer = { timeZone: zone, timeZoneMode: "AUTO" as const };
      }
      // The API's zones are the JVM's; one this server cannot count in is
      // not saved (as in the report's route).
      if (!isTimeZone(answer.timeZone)) {
        console.error(
          "The API answered a time zone this server does not know.",
        );
        return { status: "failed" };
      }

      const store = await cookies();
      // AUTO answers for the browser zone it was sent. A pick is the zone in
      // use whatever the browser says; the cookie keeps the browser's last.
      const browser =
        mode === "AUTO"
          ? zone
          : (readZoneCookies(store).browser ?? answer.timeZone);
      const saved: SavedZone = {
        mode: answer.timeZoneMode,
        zone: answer.timeZone,
        browser,
      };
      writeSavedZone(store, saved);
      return {
        status: "saved",
        zone: resolveZone({ saved, browser, stored: null }),
        mode: saved.mode,
      };
    },
    hasLocale(routing.locales, locale) ? locale : routing.defaultLocale,
  );
}
