// The user's time zone, which decides which day is "today" for them: on the
// board, in the panel, in the board's filter and in the search. The API keeps
// it (`/api/v2/time-zone`): AUTO follows the browser's zone, which the app
// reports, and MANUAL is a zone the user picked. Two cookies bring it to the
// server's render, so the server and the browser show the same day:
//
// - `tb_zone_browser` (`__Host-tb_zone_browser` on https): the browser's zone,
//   written by the browser itself before anything is painted (zone-script.tsx);
// - the saved zone (`tb_zone`, http-only): the API's last answer and the
//   browser zone it answered (src/server/zone).
//
// Both are only hints for the render: whatever they hold is checked here.

/** The zone "today" was counted in before the user had one: the users are in Norway. */
export const fallbackTimeZone = "Europe/Oslo";

/** The browser's zone, `encodeURIComponent`-ed. Written by the browser. */
export const browserZoneCookie = "tb_zone_browser";

/**
 * Its name on https: `__Host-`, so that no other host of the domain can set
 * one (a sibling subdomain can set a plain `tb_zone_browser` for this host).
 * The plain name stays for http (`next start` on localhost, the e2e tests).
 */
export const secureBrowserZoneCookie = `__Host-${browserZoneCookie}`;

export type ZoneMode = "AUTO" | "MANUAL";

/** The API's answer: `GET /api/v2/time-zone` and the two PUTs. */
export type ZoneAnswer = { timeZone: string; timeZoneMode: ZoneMode };

/** What the saved zone's cookie holds. */
export type SavedZone = {
  mode: ZoneMode;
  /** The zone in use, as the API answered it. */
  zone: string;
  /** The browser's zone that the API answered for. */
  browser: string;
};

// The API takes at most 50 characters (`user_settings.time_zone`). An IANA id
// starts with a letter and has letters, digits and `/_+-` after it; this keeps
// out the offsets that `Intl` takes as well ("+01:00").
const idPattern = /^[A-Za-z][A-Za-z0-9/_+-]{0,49}$/;

/** True for a zone id the browser and the server can count days in. */
export function isTimeZone(id: string): boolean {
  if (!idPattern.test(id)) return false;
  try {
    new Intl.DateTimeFormat("en", { timeZone: id });
    return true;
  } catch {
    return false;
  }
}

function decoded(text: string): string | null {
  try {
    return decodeURIComponent(text);
  } catch {
    return null;
  }
}

/** The zone in the browser's cookie, or null when it holds none. */
export function readBrowserZone(value: string | undefined): string | null {
  const zone = value ? decoded(value) : null;
  return zone !== null && isTimeZone(zone) ? zone : null;
}

/** The saved zone's cookie value: `MODE|zone|browser`, each zone encoded. */
export function savedZoneValue({ mode, zone, browser }: SavedZone): string {
  return [mode, encodeURIComponent(zone), encodeURIComponent(browser)].join(
    "|",
  );
}

/** The saved zone, or null for anything the app did not write. */
export function readSavedZone(value: string | undefined): SavedZone | null {
  const parts = value?.split("|") ?? [];
  if (parts.length !== 3) return null;
  const [mode, zoneText = "", browserText = ""] = parts;
  if (mode !== "AUTO" && mode !== "MANUAL") return null;
  const zone = decoded(zoneText);
  const browser = decoded(browserText);
  if (zone === null || browser === null) return null;
  if (!isTimeZone(zone) || !isTimeZone(browser)) return null;
  return { mode, zone, browser };
}

/**
 * The zone to count "today" in:
 *
 * - a saved MANUAL zone: the user picked it;
 * - a saved AUTO zone: the browser's zone when the browser now says another
 *   (AUTO follows the browser; the report tells the API next), else the saved
 *   one (the API may answer its own name for the browser's zone, an alias);
 * - nothing saved: the API's stored zone (`stored`), the browser's in AUTO;
 * - nothing known: the browser's zone, else `fallbackTimeZone`.
 */
export function resolveZone({
  saved,
  browser,
  stored,
}: {
  saved: SavedZone | null;
  browser: string | null;
  stored: ZoneAnswer | null;
}): string {
  if (saved) {
    if (saved.mode === "MANUAL") return saved.zone;
    return browser !== null && browser !== saved.browser ? browser : saved.zone;
  }
  if (stored && isTimeZone(stored.timeZone)) {
    if (stored.timeZoneMode === "MANUAL") return stored.timeZone;
    return browser ?? stored.timeZone;
  }
  return browser ?? fallbackTimeZone;
}

/**
 * The zone "Velg selv" (MANUAL) starts from: the zone in use. In AUTO that is
 * the browser's, not the API's AUTO zone, which may be another device's last
 * report or the API's "UTC" before any; else the browser's.
 */
export function manualStart(
  current: { mode: ZoneMode; zone: string } | null,
  browser: string | null,
): string | null {
  if (current?.mode === "AUTO") return browser ?? current.zone;
  return current?.zone ?? browser;
}
