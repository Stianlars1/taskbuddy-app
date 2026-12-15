import "server-only";

import { z } from "zod";

import { apiRequest } from "./client";

const sessionUserSchema = z.object({
  id: z.number(),
  email: z.string(),
  firstName: z.string(),
  lastName: z.string(),
  profilePictureUrl: z.string().nullable(),
  locale: z.string().nullable(),
});

const tokensSchema = z.object({
  accessToken: z.string().min(1),
  refreshToken: z.string().min(1),
});

const sessionSchema = tokensSchema.extend({ user: sessionUserSchema });

export type SessionTokens = z.output<typeof tokensSchema>;
export type Session = z.output<typeof sessionSchema>;

export function signIn(credentials: {
  email: string;
  password: string;
}): Promise<Session> {
  return apiRequest({
    path: "/api/auth/sign-in",
    method: "POST",
    body: { email: credentials.email, password: credentials.password },
    schema: sessionSchema,
  });
}

export function signUp(account: {
  email: string;
  password: string;
  firstName: string;
  lastName: string;
}): Promise<Session> {
  return apiRequest({
    path: "/api/auth/sign-up",
    method: "POST",
    body: {
      email: account.email,
      password: account.password,
      firstName: account.firstName,
      lastName: account.lastName,
      // The API requires both. The app has no user names: people sign in with
      // their e-mail address.
      username: account.email,
      displayName: `${account.firstName} ${account.lastName}`,
    },
    schema: sessionSchema,
  });
}

/**
 * Trades a refresh token for a new pair. The API revokes the old refresh token
 * at once, so this must run once per token: see session/refresh.ts. The answer
 * also has the user, which is not read: a change in it must not cost a session
 * whose old token is already spent.
 */
export function refreshTokens(refreshToken: string): Promise<SessionTokens> {
  return apiRequest({
    path: "/api/auth/refresh",
    method: "POST",
    body: { refreshToken },
    schema: tokensSchema,
  });
}

/**
 * Ends one session at the API (`POST /api/v2/auth/sign-out`): its refresh
 * token is revoked. No access token goes with it, on purpose: an expired one
 * would be refused before the route runs. The API answers 204 for any token,
 * known or not.
 */
export async function revokeRefreshToken(
  refreshToken: string,
  timeoutMs?: number,
): Promise<void> {
  await apiRequest({
    path: "/api/v2/auth/sign-out",
    method: "POST",
    body: { refreshToken },
    schema: z.null(),
    timeoutMs,
  });
}

/**
 * Ends every session of the user (`POST /api/v2/auth/sign-out-everywhere`):
 * every refresh token is revoked. Access tokens stay valid until they expire
 * (an hour at most), so the app drops its own cookies at once.
 */
export async function signOutEverywhere(accessToken: string): Promise<void> {
  await apiRequest({
    path: "/api/v2/auth/sign-out-everywhere",
    method: "POST",
    token: accessToken,
    schema: z.null(),
  });
}
