import "server-only";

import { type Locale, routing } from "@/i18n/routing";
import { searchPath } from "@/lib/search/path";
import { signOutPath } from "@/lib/sign-out-path";
import { timeZonePath } from "@/lib/zone/path";

/** Where signed-out people are sent, under the locale. */
export const signInPath = "/sign-in";
export const forgotPasswordPath = "/forgot-password";
const authPaths = [signInPath, "/sign-up", forgotPasswordPath];
/**
 * Where the link in the reset mail leads (`?token=`). Not an auth page: a user
 * who is signed in can use a link too, and is not sent away from it.
 */
export const resetPasswordPath = "/reset-password";

export type Place =
  /** No locale in the path (or not a valid path): next-intl deals with it. */
  | { kind: "unlocalized" }
  /** Not an address in this app, and none after next-intl adds a locale. */
  | { kind: "nowhere" }
  /**
   * "sign-out" is where a POST ends the session: a route handler, no page.
   * "reset" is the page a reset link opens, for anyone: src/server/auth/reset-token.ts.
   */
  | { kind: "auth" | "protected" | "sign-out" | "reset"; locale: Locale };

/**
 * The path as next-intl reads it before it looks for a locale (`decodePathname`
 * and `sanitizePathname` in next-intl/middleware). It rewrites /%65n/boards to
 * /en/boards, so a gate that read the raw path would let that one through.
 */
function canonicalPath(pathname: string): string | undefined {
  try {
    return decodeURI(pathname.replace(/%25/g, "%2525"))
      .replace(/\\/g, "%5C")
      .replace(/[\t\n\r]/g, "")
      .replace(/\/+/g, "/");
  } catch {
    return undefined;
  }
}

/**
 * next-intl takes what follows the locale with `(.*)` (`getNormalizedPathname`),
 * which ends at a line or paragraph separator: "/en/sign-in\u2028x" is shown as
 * /en/sign-in. The other two line ends are gone by then, see `canonicalPath`.
 */
function splitLocale(path: string): { locale?: Locale; rest: string } {
  const [, first = "", ...others] = path.split("/");
  const locale = routing.locales.find(
    (candidate) => candidate === first.toLowerCase(),
  );
  if (!locale) return { rest: path };
  const [rest = ""] = others.join("/").split(/[\u2028\u2029]/, 1);
  return { locale, rest: `/${rest}` };
}

const withoutLastSlash = (rest: string) => rest.replace(/\/$/, "");
const isAuthPath = (rest: string) => authPaths.includes(withoutLastSlash(rest));
const isSignOutPath = (rest: string) => withoutLastSlash(rest) === signOutPath;
// Also the page the proxy shows in its place without a token: asked for
// directly, it is the same page, and no protected one.
const isResetPath = (rest: string) =>
  [resetPasswordPath, `${resetPasswordPath}/no-link`].includes(
    withoutLastSlash(rest),
  );

/**
 * A path without a locale that asks for a file, or for something other than a
 * page. The files that exist never get here: the matcher in src/proxy.ts leaves
 * them out.
 */
const isNoPage = (path: string) =>
  path.includes(".") || /^\/(api|trpc|_next|_vercel)(\/|$)/.test(path);

/** False for a path with a broken `%` sequence, which Next answers with 500. */
export function isWellFormed(pathname: string): boolean {
  return canonicalPath(pathname) !== undefined;
}

export function placeOf(pathname: string): Place {
  const path = canonicalPath(pathname) ?? "/";
  const { locale, rest } = splitLocale(path);
  if (!locale) return { kind: isNoPage(path) ? "nowhere" : "unlocalized" };
  if (isSignOutPath(rest)) return { kind: "sign-out", locale };
  if (isResetPath(rest)) return { kind: "reset", locale };
  return { kind: isAuthPath(rest) ? "auth" : "protected", locale };
}

/**
 * True for a path nobody is sent to after signing in: an auth page, the page
 * of a reset link, or an address that only takes a POST (signing out, the
 * search, the time-zone report) and has no page. Also without a locale:
 * next-intl adds one and ends at the same place.
 */
export function leadsNowhereSignedIn(pathname: string): boolean {
  const { rest } = splitLocale(canonicalPath(pathname) ?? pathname);
  return (
    isAuthPath(rest) ||
    isResetPath(rest) ||
    isSignOutPath(rest) ||
    withoutLastSlash(rest) === searchPath ||
    withoutLastSlash(rest) === timeZonePath
  );
}

/** The page of a reset link, with or without a locale. */
export function isResetPasswordPath(pathname: string): boolean {
  const { rest } = splitLocale(canonicalPath(pathname) ?? pathname);
  return isResetPath(rest);
}
