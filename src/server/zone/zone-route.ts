import "server-only";

import { hasLocale } from "next-intl";
import { type NextRequest, NextResponse } from "next/server";
import { z } from "zod";

import { routing } from "@/i18n/routing";
import type { ZoneRouteAnswer } from "@/lib/zone/answer";
import {
  isTimeZone,
  resolveZone,
  type SavedZone,
  type ZoneAnswer,
} from "@/lib/zone/zone";

import { getTimeZone, reportBrowserZone } from "../api/time-zone";
import { isApiError } from "../api/errors";
import { readCapped } from "../http/read-capped";
import { readSession } from "../session/cookies";
import { writeSavedZone } from "./cookies";

// The browser's report of its time zone: a route of the app, not a server
// action. An action that sets a cookie makes Next render the page again in its
// answer, every time; this route answers the zone in use, and the browser asks
// for a new render only when the page shows a day in another
// (components/zone/shown-zone.tsx).

const maxBodyBytes = 256;

const bodySchema = z.strictObject({ timeZone: z.string() });

function answer(status: number, body: ZoneRouteAnswer): NextResponse {
  return NextResponse.json(body, {
    status,
    headers: { "cache-control": "no-store" },
  });
}

/**
 * The zone a request reports, or the answer that refuses it. As the search
 * route: only this site's pages send one (`Sec-Fetch-Site`, and JSON, which a
 * page on another site cannot send without asking first).
 */
async function zoneIn(request: NextRequest): Promise<string | NextResponse> {
  const site = request.headers.get("sec-fetch-site");
  if (site !== null && site !== "same-origin") {
    return answer(403, { status: "failed" });
  }
  const type = request.headers.get("content-type") ?? "";
  if (!/^application\/json(\s*;|$)/i.test(type)) {
    return answer(415, { status: "invalid" });
  }
  const text = await readCapped(request, maxBodyBytes);
  if (text === null) return answer(413, { status: "invalid" });
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return answer(400, { status: "invalid" });
  }
  const parsed = bodySchema.safeParse(body);
  return parsed.success && isTimeZone(parsed.data.timeZone)
    ? parsed.data.timeZone
    : answer(400, { status: "invalid" });
}

function failed(error: unknown): NextResponse {
  if (!isApiError(error)) throw error;
  if (error.kind === "unauthorized")
    return answer(401, { status: "signedOut" });
  // The message names the kind and the HTTP status: not the token.
  console.error(`Reporting the time zone failed. ${error.message}`);
  return answer(502, { status: "failed" });
}

/**
 * `POST /<locale>/time-zone` with `{ "timeZone": "Europe/Oslo" }`, the
 * browser's zone: tells the API (`PUT /api/v2/time-zone/browser`; an id the API
 * does not know falls back to `GET /api/v2/time-zone`: its MANUAL zone, else the
 * browser's in AUTO), saves the answer in the zone cookie and answers the zone
 * the user's days are now counted in.
 */
export async function zoneRoute(
  request: NextRequest,
  locale: string,
): Promise<NextResponse> {
  if (!hasLocale(routing.locales, locale)) {
    return answer(404, { status: "invalid" });
  }
  const zone = await zoneIn(request);
  if (zone instanceof NextResponse) return zone;

  // The rules of the search route: the proxy has refreshed an access token
  // that had run out, so only a refresh token means the API gave no answer.
  const { accessToken, refreshToken } = readSession(request.cookies);
  if (!accessToken) {
    return refreshToken
      ? answer(502, { status: "failed" })
      : answer(401, { status: "signedOut" });
  }

  let stored: ZoneAnswer;
  try {
    stored = await reportBrowserZone(accessToken, zone);
  } catch (error) {
    if (!isApiError(error) || error.kind !== "validation") return failed(error);
    // A zone this browser knows and the API does not. A zone the user picked
    // stays; in AUTO the days are counted in the browser's zone, which this
    // server knows (`zoneIn`), and not in the API's own placeholder ("UTC"
    // before any report): AUTO means the browser's zone.
    let answered: ZoneAnswer;
    try {
      answered = await getTimeZone(accessToken);
    } catch (second) {
      return failed(second);
    }
    stored =
      answered.timeZoneMode === "MANUAL"
        ? answered
        : { timeZone: zone, timeZoneMode: "AUTO" };
  }
  // The API's zones are the JVM's; one that this server cannot count in is
  // not saved, and the page keeps what it has.
  if (!isTimeZone(stored.timeZone)) {
    console.error("The API answered a time zone this server does not know.");
    return answer(502, { status: "failed" });
  }

  // Not "changed": what the page was rendered with is not in this request's
  // cookies (another report may have saved a zone since). The page says it.
  const saved: SavedZone = {
    mode: stored.timeZoneMode,
    zone: stored.timeZone,
    browser: zone,
  };
  const now = resolveZone({ saved, browser: zone, stored: null });
  const response = answer(200, {
    status: "saved",
    zone: now,
    mode: saved.mode,
  });
  writeSavedZone(response.cookies, saved);
  return response;
}
