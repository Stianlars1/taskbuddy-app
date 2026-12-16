import "server-only";

import { cache } from "react";

import type { Locale } from "@/i18n/routing";

import { getMe, type Me } from "../api/me";
import { type BasicUser, getBasicUser } from "../api/user";
import { withAccessToken } from "./with-access-token";

/**
 * The signed-in user, or a redirect to sign-in. The proxy takes an access cookie
 * at its word; this asks the API, so everything that shows or changes a user's
 * data starts here.
 *
 * It reads cookies: call it in a component inside a <Suspense> boundary, never
 * at the top of a page or a layout. Within one render the API is asked once. The
 * answer is kept nowhere else. A server action passes the locale: it cannot read
 * the one in the address.
 *
 * Throws an `ApiError` when the API is away. That is no reason to sign anyone
 * out, and `src/app/[locale]/error.tsx` shows it. The rules are those of
 * `withAccessToken`.
 */
export const getCurrentUser = cache((locale?: Locale): Promise<BasicUser> =>
  withAccessToken(getBasicUser, locale),
);

/**
 * The signed-in user as `GET /api/v2/me` has them: the name, the language and
 * a signed link to the picture. The same rules as `getCurrentUser`.
 */
export const getCurrentMe = cache((locale?: Locale): Promise<Me> =>
  withAccessToken(getMe, locale),
);
