import "server-only";

import type {
  PasswordChangeResult,
  PasswordErrorCode,
} from "@/lib/password-change";

import type { ApiError } from "../api/errors";

/** The API's `reason` for a new password it does not take, as a field error. */
const reasonCodes: Record<string, PasswordErrorCode> = {
  TOO_SHORT: "passwordTooShort",
  TOO_SIMPLE: "passwordTooSimple",
  TOO_LONG: "passwordTooLong",
};

/**
 * What a refused password change means for the form, by the API's `code` (not
 * its status: a 401 would mean the session is gone). Undefined when the API
 * did not say no to a field.
 */
export function passwordRefusal(
  error: ApiError,
): PasswordChangeResult | undefined {
  if (error.code === "INCORRECT_PASSWORD") {
    return { status: "refused", fieldErrors: { currentPassword: "incorrect" } };
  }
  if (error.code === "PASSWORD_UNCHANGED") {
    return { status: "refused", fieldErrors: { newPassword: "unchanged" } };
  }
  if (error.code === "VALIDATION_FAILED" && error.reason) {
    const code = reasonCodes[error.reason] ?? "invalid";
    return { status: "refused", fieldErrors: { newPassword: code } };
  }
  return undefined;
}
