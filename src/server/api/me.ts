import "server-only";

import { z } from "zod";

import type { Locale } from "@/i18n/routing";
import type { PictureType } from "@/lib/profile/picture";
import { pictureMime } from "@/lib/profile/picture";

import type { SessionTokens } from "./auth";
import { apiRequest } from "./client";

// The signed-in user's own account (`/api/v2/me`): the profile (name,
// language, picture) and what Settings' Passord and Konto need. The e-mail
// change is not here yet (APP-4b).

const meSchema = z.object({
  firstName: z.string(),
  lastName: z.string(),
  email: z.string(),
  language: z.enum(["nb", "en"]),
  /**
   * A signed link to the picture, valid for 7 days and new on every read, or
   * null. It opens the picture for whoever has it: it goes to the page that
   * shows it, and to no log.
   */
  pictureUrl: z.string().nullable(),
  pendingEmail: z.string().nullable(),
});

export type Me = z.output<typeof meSchema>;

/** The signed-in user (`GET /api/v2/me`). */
export function getMe(
  accessToken: string,
  options: { timeoutMs?: number } = {},
): Promise<Me> {
  return apiRequest({
    path: "/api/v2/me",
    token: accessToken,
    schema: meSchema,
    timeoutMs: options.timeoutMs,
  });
}

/** What `PATCH /api/v2/me` takes: any of these, at least one. */
export type MePatch = Partial<{
  firstName: string;
  lastName: string;
  language: Locale;
}>;

/**
 * Changes the name or the language (`PATCH /api/v2/me`) and answers the user
 * after it. A value that breaks a rule is a `validation` error (400), and
 * nothing is changed; another write holding the account is `ACCOUNT_BUSY`
 * (409).
 */
export function patchMe(accessToken: string, patch: MePatch): Promise<Me> {
  return apiRequest({
    path: "/api/v2/me",
    method: "PATCH",
    token: accessToken,
    body: patch,
    schema: meSchema,
  });
}

/**
 * How long a picture may take. The API waits up to 2 s for a decode and up to
 * 10 s for the account's lock; the body itself is sent from memory.
 */
const pictureTimeoutMs = 25_000;

/**
 * Sets the picture (`PUT /api/v2/me/picture`): its bytes are the body, as they
 * are. Refused: 413 (`PAYLOAD_TOO_LARGE`, more than 5 MiB), 400
 * `VALIDATION_FAILED` with `reason` `NOT_JPEG_OR_PNG`, `UNREADABLE` or
 * `TOO_MANY_PIXELS`, 408 `PICTURE_TOO_SLOW`, 503 `PICTURE_BUSY`, 409
 * `ACCOUNT_BUSY`. The picture the user had is kept then.
 */
export function putPicture(
  accessToken: string,
  picture: { data: Uint8Array<ArrayBuffer>; type: PictureType },
): Promise<Me> {
  return apiRequest({
    path: "/api/v2/me/picture",
    method: "PUT",
    token: accessToken,
    bytes: { data: picture.data, contentType: pictureMime[picture.type] },
    schema: meSchema,
    timeoutMs: pictureTimeoutMs,
  });
}

/** Removes the picture (`DELETE /api/v2/me/picture`): 204, also when none. */
export async function removePicture(accessToken: string): Promise<void> {
  await apiRequest({
    path: "/api/v2/me/picture",
    method: "DELETE",
    token: accessToken,
    schema: z.null(),
  });
}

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
