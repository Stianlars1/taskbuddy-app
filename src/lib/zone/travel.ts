import { offsetMinutes } from "./names";
import { type ZoneMode } from "./zone";

// The travel notice (components/zone/travel-notice.tsx): the user picked a
// zone (MANUAL) and the browser is now in one that counts another time, as on
// a trip. The notice offers the browser's zone, or to keep the picked one.
// "Keep" is remembered in this browser for that pair of zones, so it does not
// ask again until either changes.

/** What "keep" remembers: the picked zone and the browser's, together. */
export function keptValue(picked: string, browser: string): string {
  return `${picked}|${browser}`;
}

/** Where "keep" is remembered (localStorage). */
export const keptKey = "tb-zone-kept";

/**
 * The zone to offer, or null for no notice: only when the user picked a zone
 * (MANUAL), the browser's is another that counts another time now (Oslo and
 * Stockholm never differ, so a trip between them changes no day), and the
 * user has not kept the picked zone for this browser zone.
 */
export function travelOffer({
  mode,
  zone,
  browser,
  kept,
  at,
}: {
  mode: ZoneMode;
  /** The zone in use: the picked one in MANUAL. */
  zone: string;
  /** The browser's zone, or null when it does not say. */
  browser: string | null;
  /** What "keep" remembered, or null. */
  kept: string | null;
  /** Now, as a timestamp. */
  at: number;
}): string | null {
  if (mode !== "MANUAL" || browser === null || browser === zone) return null;
  if (kept === keptValue(zone, browser)) return null;
  try {
    if (offsetMinutes(zone, at) === offsetMinutes(browser, at)) return null;
  } catch {
    // A zone this browser cannot count in: nothing to offer.
    return null;
  }
  return browser;
}
