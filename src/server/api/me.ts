import "server-only";

import { z } from "zod";

import type { SessionTokens } from "./auth";
import { apiRequest } from "./client";

// The signed-in user's own account (`/api/v2/me`). Profile fields come later
// (APP-4); this has what Settings' Passord and Konto need.

const tokensSchema = z.object({
  accessToken: z.string().min(1),
  refreshToken: z.string().min(1),
});

/**
 * Changes the password (`PUT /api/v2/me/password`). Every refresh token from
 * before is revoked, this device's too, and the answer is a new pair for this
 * device: the other devices are signed out, this one stays in.
 *
 * Refused (`ApiError.code`): `INCORRECT_PASSWORD` (403) for a wrong current
 * password, `PASSWORD_UNCHANGED` (400) for the same one again, and
 * `VALIDATION_FAILED` (400) with `reason` `TOO_SHORT`, `TOO_SIMPLE`,
 * `TOO_LONG` or `INVALID` for a new one that breaks a rule.
 */
export function changePassword(
  accessToken: string,
  passwords: { currentPassword: string; newPassword: string },
): Promise<SessionTokens> {
  return apiRequest({
    path: "/api/v2/me/password",
    method: "PUT",
    token: accessToken,
    body: {
      currentPassword: passwords.currentPassword,
      newPassword: passwords.newPassword,
    },
    schema: tokensSchema,
  });
}

/**
 * How long a deletion may take. The API waits up to 10 s for each lock the
 * deletion needs before it answers `ACCOUNT_BUSY`, so the default 10 s would
 * give up before that answer, or while the deletion commits.
 */
const deleteTimeoutMs = 25_000;

/**
 * Deletes the account and everything in it (`DELETE /api/v2/me`), at once.
 * Refused: `INCORRECT_PASSWORD` (403) for a wrong password, `ACCOUNT_BUSY`
 * (409) when another write holds the account; nothing is deleted then.
 */
export async function deleteAccount(
  accessToken: string,
  password: string,
): Promise<void> {
  await apiRequest({
    path: "/api/v2/me",
    method: "DELETE",
    token: accessToken,
    body: { password },
    schema: z.null(),
    timeoutMs: deleteTimeoutMs,
  });
}
