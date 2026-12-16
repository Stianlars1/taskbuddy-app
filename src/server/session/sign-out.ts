import "server-only";

import { hasLocale } from "next-intl";
import { NextResponse } from "next/server";

import { getPathname } from "@/i18n/navigation";
import { routing } from "@/i18n/routing";
import { deletedNotice, noticeParam } from "@/lib/sign-in-notice";

import { revokeRefreshToken } from "../api/auth";
import { clearResetToken } from "../auth/reset-token";
import { clearSavedZone } from "../zone/cookies";
import { clearSessionCookies, type CookieReader, readSession } from "./cookies";
import { signInPath } from "./paths";

// Signing out is a POST that the browser sends by itself, from a form, and not a
// server action. An action that changes cookies makes Next render the page again
// in its answer. That render finds no session and goes to sign-in inside the old
// document, where the user's data stays, hidden, until a new document arrives:
// a race. The answer to a form the browser sent is a new document, always.

/**
 * Whether the browser sent the request from a page of this app. Without this,
 * a form on any other site could sign a visitor out. A route handler gets none
 * of the checks Next makes for a server action, so this is that check
 * (`action-handler.js`: the host of `Origin` against `x-forwarded-host`, or
 * `Host`), and stricter: what the browser says about itself in `Sec-Fetch-Site`
 * counts too, and a request that says nothing at all is refused.
 */
function isFromThisApp(headers: Headers): boolean {
  const site = headers.get("sec-fetch-site");
  if (site !== null && site !== "same-origin") return false;

  const origin = headers.get("origin");
  // "null" is what a browser sends when it will not say, as with the referrer
  // policy `no-referrer`. A page in a sandboxed frame gets it too.
  if (origin === null || origin === "null") return site === "same-origin";

  const [forwardedHost = ""] = (headers.get("x-forwarded-host") ?? "").split(
    ",",
    1,
  );
  const host = forwardedHost.trim() || headers.get("host");
  return URL.canParse(origin) && new URL(origin).host === host;
}

const answer = (status: number, text: string | null, location?: string) =>
  new NextResponse(text, {
    status,
    headers: { "cache-control": "no-store", ...(location && { location }) },
  });

/** How long sign-out waits for the API before it signs out here anyway. */
const revokeTimeoutMs = 3_000;

/**
 * Ends the session at the API (`POST /api/v2/auth/sign-out`, so that its
 * refresh token can renew nothing more), then in this browser: deletes both
 * cookies and sends the browser to sign-in in the language of the path. When
 * the API cannot be reached or says no, the user is signed out here all the
 * same: the token then lives on at the API until it expires.
 *
 * The API is asked first and the cookies go after, in one answer: a refresh
 * that starts after the revoke finds its token revoked. The gate does no
 * session work for this address (gate.ts), so no refreshed pair can come with
 * it. This narrows the race with a renewal and does not close it: a refresh
 * the same browser started just before (another tab) has rotated the token
 * already, so the revoke ends the old one and the new one lives on at the API
 * until it expires. Closing that needs the API to revoke the whole chain.
 *
 * `locale` is the first part of the path, as the visitor wrote it. The address
 * to go to is made from a locale the app has, and from nothing else. `after`
 * is what the page that posted says happened: `deleted` for an account that
 * was just deleted, which sign-in then tells the user.
 */
export async function signOut(
  request: { headers: Headers; cookies: CookieReader; after?: unknown },
  locale: string,
): Promise<NextResponse> {
  if (!hasLocale(routing.locales, locale)) return answer(404, "Not found");
  if (!isFromThisApp(request.headers)) return answer(403, "Forbidden");

  const { refreshToken } = readSession(request.cookies);
  if (refreshToken) {
    try {
      await revokeRefreshToken(refreshToken, revokeTimeoutMs);
    } catch (error) {
      // The error names the kind and the status, never the token.
      console.error("Signing out at the API failed; signed out here.", error);
    }
  }

  const href =
    request.after === deletedNotice
      ? { pathname: signInPath, query: { [noticeParam]: deletedNotice } }
      : signInPath;
  // 303: the browser asks for sign-in with GET.
  const response = answer(303, null, getPathname({ href, locale }));
  clearSessionCookies(response.cookies);
  // The saved zone is this user's (src/server/zone).
  clearSavedZone(response.cookies);
  // A reset link opened in this browser is not for whoever comes next.
  clearResetToken(response.cookies);
  return response;
}
