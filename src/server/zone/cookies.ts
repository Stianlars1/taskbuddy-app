import "server-only";

import {
  browserZoneCookie,
  readBrowserZone,
  secureBrowserZoneCookie,
  readSavedZone,
  type SavedZone,
  savedZoneValue,
} from "@/lib/zone/zone";

import type { CookieReader, CookieWriter } from "../session/cookies";

// The saved zone's cookie: the API's last answer about the user's zone and the
// browser zone it answered (src/lib/zone/zone.ts). It belongs to one user, so
// signing in and signing out delete it.

const day = 24 * 60 * 60;
const savedLifetime = 30 * day;

const isProduction = () => process.env.NODE_ENV === "production";

/** As the session's cookies: `__Host-` in production, for this host only. */
function savedZoneName(): string {
  return `${isProduction() ? "__Host-" : ""}tb_zone`;
}

function options(maxAge: number) {
  return {
    httpOnly: true as const,
    sameSite: "lax" as const,
    path: "/" as const,
    secure: isProduction(),
    maxAge,
    // See cookieOptions in session/cookies.ts: Next loses a `Max-Age` of 0.
    ...(maxAge === 0 && { expires: 0 as const }),
  };
}

export type ZoneCookies = {
  saved: SavedZone | null;
  browser: string | null;
};

/**
 * The saved zone and the browser's. The browser's `__Host-` cookie (https)
 * wins over a plain one, which another host of the domain could have set; the
 * plain one is the browser's own on http.
 */
export function readZoneCookies(store: CookieReader): ZoneCookies {
  const browser =
    store.get(secureBrowserZoneCookie) ?? store.get(browserZoneCookie);
  return {
    saved: readSavedZone(store.get(savedZoneName())?.value),
    browser: readBrowserZone(browser?.value),
  };
}

export function writeSavedZone(store: CookieWriter, saved: SavedZone): void {
  store.set(savedZoneName(), savedZoneValue(saved), options(savedLifetime));
}

export function clearSavedZone(store: CookieWriter): void {
  store.set(savedZoneName(), "", options(0));
}
