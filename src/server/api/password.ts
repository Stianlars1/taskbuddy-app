import "server-only";

import { z } from "zod";

import { apiRequest } from "./client";
import { isApiError } from "./errors";

/**
 * Asks the API to mail a reset link (`POST /api/v2/auth/forgot-password`). It
 * answers 204 whether or not the address has an account, and before it looks:
 * the mail goes out after the answer. Anything else is a failure.
 */
export async function requestPasswordReset(email: string): Promise<void> {
  await apiRequest({
    path: "/api/v2/auth/forgot-password",
    method: "POST",
    body: { email },
    schema: z.null(),
  });
}

/**
 * Sets a new password with the token of a reset link (v1's
 * `POST /api/user/reset-password`, which the mail's link is made for). The API
 * signs out every session of the user. It refuses with 400 and a `code`:
 * INVALID_RESET_TOKEN for a token that is unknown, used or expired, and
 * PASSWORD_UNCHANGED for the password the account has now. It checks no other
 * rule: the caller does.
 */
export async function resetPassword(reset: {
  token: string;
  newPassword: string;
}): Promise<void> {
  try {
    await apiRequest({
      path: "/api/user/reset-password",
      method: "POST",
      body: { token: reset.token, newPassword: reset.newPassword },
      schema: z.unknown(),
    });
  } catch (error) {
    // Its 200 is a sentence for people, in a body that says it is JSON and is
    // not. The status is what counts.
    const succeeded =
      isApiError(error) &&
      error.kind === "invalid_response" &&
      error.status !== undefined &&
      error.status >= 200 &&
      error.status < 300;
    if (!succeeded) throw error;
  }
}
