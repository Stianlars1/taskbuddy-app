import "server-only";

import { type NextRequest, NextResponse } from "next/server";

import type { CookieReader } from "../session/cookies";
import { resetPasswordPath } from "../session/paths";

// The token of a reset link (`/reset-password?token=…`, from the API's mail),
// moved out of the address as soon as it arrives: the proxy keeps it in a
// cookie of its own and sends the browser to the same page without it. The
// address bar, the history, the page's HTML and any Referer then never hold
// it, a reload keeps working, and the form works without JavaScript: the
// server action reads the cookie. The app never logs it and sends it to the API
// only; the request line of the link itself is the mail's to decide.

/** Also used to delete: a browser only drops a cookie whose attributes match. */
type ResetCookieOptions = {
  httpOnly: true;
  sameSite: "lax";
  path: "/";
  secure: boolean;
  /** Only to delete it: it is kept for the browser session otherwise. */
  maxAge?: 0;
  expires?: 0;
};

/** Fits `cookies()` in a server action and `NextResponse.cookies`. */
export type ResetCookieWriter = {
  set(name: string, value: string, options: ResetCookieOptions): unknown;
};

/**
 * What a token of the API looks like, with room to spare: today a UUID. A
 * value outside this is no token, and never becomes a cookie.
 */
const tokenPattern = /^[A-Za-z0-9-]{1,128}$/;

const isProduction = () => process.env.NODE_ENV === "production";

// `__Host-`, as the session cookies: Secure, the whole host, no domain. One
// name, so the newest link opened in this browser is the one the form uses.
const cookieName = () => `${isProduction() ? "__Host-" : ""}tb_reset`;

/**
 * A cookie for the browser session: one left behind on a shared computer goes
 * when the browser closes. The API still lets the link work 24 hours at most.
 */
function cookieOptions(remove: boolean): ResetCookieOptions {
  return {
    httpOnly: true,
    // Lax: the link is opened from a mail, which is another site. A Strict
    // cookie set on that visit would not come along on the redirect after it.
    sameSite: "lax",
    path: "/",
    secure: isProduction(),
    // As for the session cookies (cookies.ts): Next loses a Max-Age of 0 on
    // the proxy's response.
    ...(remove && { maxAge: 0, expires: 0 }),
  };
}

/** The token the visitor came with, when it looks like one. */
export function readResetToken(cookies: CookieReader): string | undefined {
  const value = cookies.get(cookieName())?.value;
  return value !== undefined && tokenPattern.test(value) ? value : undefined;
}

export function clearResetToken(cookies: ResetCookieWriter): void {
  cookies.set(cookieName(), "", cookieOptions(true));
}

/**
 * On every answer whose address holds a token: the redirects on the way to
 * the page. Nothing the browser does next tells anyone where it came from.
 */
export function withNoReferrer(response: NextResponse): NextResponse {
  response.headers.set("referrer-policy", "no-referrer");
  return response;
}

/**
 * On the page itself, whose address no longer holds the token: no Referer to
 * any other host. Not `no-referrer`: with it the browser sends its form, when
 * it sends it without JavaScript, with `Origin: null`, and Next refuses that
 * server action as one from another site.
 */
export function withSameOriginReferrer(response: NextResponse): NextResponse {
  response.headers.set("referrer-policy", "same-origin");
  return response;
}

/**
 * For the proxy, on the page of a reset link (with its locale): when the
 * address has a `token`, the answer that moves it into the cookie, and
 * undefined otherwise. A token that is not one, or more than one, deletes any
 * kept before: the page then says the link does not work.
 */
export function moveResetToken(request: NextRequest): NextResponse | undefined {
  const { method, nextUrl } = request;
  if (method !== "GET" && method !== "HEAD") return undefined;
  const tokens = nextUrl.searchParams.getAll("token");
  if (tokens.length === 0) return undefined;

  const target = nextUrl.clone();
  target.searchParams.delete("token");
  // The same path, as the visitor asked for it: the proxy has checked it.
  const response = withNoReferrer(NextResponse.redirect(target, 303));
  response.headers.set("cache-control", "private, no-store");
  const [token] = tokens;
  if (tokens.length === 1 && token !== undefined && tokenPattern.test(token)) {
    response.cookies.set(cookieName(), token, cookieOptions(false));
  } else {
    clearResetToken(response.cookies);
  }
  return response;
}

/**
 * For the proxy, on the page of a reset link without a token in its address:
 * the page that says the link does not work, in its place, when no token was
 * kept either. Both pages are static, so the choice is made here and not
 * while the page is rendered: a page that read the cookie would come in a
 * part that needs JavaScript to be shown.
 */
export function showResetPage(
  request: NextRequest,
  locale: string,
): NextResponse | undefined {
  const { method, url } = request;
  if (method !== "GET" && method !== "HEAD") return undefined;
  if (readResetToken(request.cookies)) return undefined;
  return NextResponse.rewrite(
    new URL(`/${locale}${resetPasswordPath}/no-link`, url),
  );
}
