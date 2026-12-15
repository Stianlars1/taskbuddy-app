import "server-only";

import { z } from "zod";

import type { ZoneAnswer, ZoneMode } from "@/lib/zone/zone";

import { apiRequest } from "./client";

// The user's time zone (`/api/v2/time-zone`). Every endpoint answers the state
// after the request: the zone in use and whether the user picked it.

const zoneAnswerSchema = z.object({
  timeZone: z.string(),
  timeZoneMode: z.enum(["AUTO", "MANUAL"]),
});

/** The zone in use: the picked one (MANUAL), else the browser's last report. */
export function getTimeZone(accessToken: string): Promise<ZoneAnswer> {
  return apiRequest({
    path: "/api/v2/time-zone",
    token: accessToken,
    schema: zoneAnswerSchema,
  });
}

/**
 * Tells the API the browser's zone (`PUT /api/v2/time-zone/browser`), which it
 * keeps in both modes and uses in AUTO. An id the API does not know is a
 * `validation` error (400), and nothing is changed.
 */
export function reportBrowserZone(
  accessToken: string,
  timeZone: string,
): Promise<ZoneAnswer> {
  return apiRequest({
    path: "/api/v2/time-zone/browser",
    method: "PUT",
    token: accessToken,
    body: { timeZone },
    schema: zoneAnswerSchema,
  });
}

/**
 * The user's choice (`PUT /api/v2/time-zone`): MANUAL with the zone they
 * picked, or AUTO with the browser's zone, which the API then follows. An id
 * the API does not know is a `validation` error (400), and nothing is changed.
 */
export function chooseTimeZone(
  accessToken: string,
  timeZoneMode: ZoneMode,
  timeZone: string,
): Promise<ZoneAnswer> {
  return apiRequest({
    path: "/api/v2/time-zone",
    method: "PUT",
    token: accessToken,
    body: { timeZoneMode, timeZone },
    schema: zoneAnswerSchema,
  });
}
