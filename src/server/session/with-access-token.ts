import "server-only";

import { getLocale } from "next-intl/server";
import { cookies } from "next/headers";

import { redirect } from "@/i18n/navigation";
import type { Locale } from "@/i18n/routing";

import { ApiError, isApiError } from "../api/errors";
import { readSession } from "./cookies";
import { signInPath } from "./paths";

/**
 * Calls the API with the session's access token, or sends the user to
 * sign-in. Every call for a signed-in user goes through here, so the rules are
 * the same for all of them:
 *
 * - a token the API does not take (`unauthorized`) goes to sign-in;
 * - no access token but a refresh token is an `ApiError("network")`: the proxy
 *   would have refreshed had the API given a usable answer (gate.ts), and a
 *   render cannot store a new pair;
 * - no session goes to sign-in without asking the API.
 *
 * It reads cookies: call it inside a <Suspense> boundary. A server action
 * passes the locale, since it cannot read the one in the address.
 */
export async function withAccessToken<T>(
  call: (accessToken: string) => Promise<T>,
  locale?: Locale,
): Promise<T> {
  const { accessToken, refreshToken } = readSession(await cookies());

  if (accessToken) {
    try {
      return await call(accessToken);
    } catch (error) {
      if (!isApiError(error) || error.kind !== "unauthorized") throw error;
    }
  } else if (refreshToken) {
    throw new ApiError("network");
  }

  // The cookies stay, since a render cannot delete them. The proxy does it on
  // the sign-in page, where it asks the API about them again (gate.ts).
  return redirect({
    href: signInPath,
    locale: locale ?? (await getLocale()),
  });
}
