import { newPassword } from "./auth-forms";

// The form that changes the password (Settings › Passord), checked in the
// browser before it is sent and again in the server action. The messages are
// keys: the page has the texts, in the user's language.

export type PasswordField =
  "currentPassword" | "newPassword" | "repeatPassword";

export type PasswordErrorCode =
  | "currentRequired"
  | "passwordTooShort"
  | "passwordTooSimple"
  | "passwordTooLong"
  | "repeatMismatch"
  | "unchanged"
  /** The API's answer: the current password is not the account's. */
  | "incorrect"
  /** The API refused the new one for a reason the app does not check. */
  | "invalid";

export type PasswordFieldErrors = Partial<
  Record<PasswordField, PasswordErrorCode>
>;

export type PasswordChange = {
  currentPassword: string;
  newPassword: string;
  repeatPassword: string;
};

/**
 * The first broken rule of each field, or nothing. A password is never
 * trimmed: a space can be part of it.
 */
export function checkPasswordChange(
  values: PasswordChange,
): PasswordFieldErrors {
  const errors: PasswordFieldErrors = {};
  if (values.currentPassword === "") errors.currentPassword = "currentRequired";

  const parsed = newPassword.safeParse(values.newPassword);
  if (!parsed.success) {
    errors.newPassword = parsed.error.issues[0]?.message as PasswordErrorCode;
  } else if (values.newPassword === values.currentPassword) {
    errors.newPassword = "unchanged";
  }

  if (values.repeatPassword !== values.newPassword) {
    errors.repeatPassword = "repeatMismatch";
  }
  return errors;
}

/**
 * What the action answers. Sent to the browser, so never a password.
 *
 * - `saved`: the password is changed; this device has a new session and the
 *   others are signed out.
 * - `refused`: a field is wrong (`fieldErrors`); nothing changed.
 * - `failed`: nothing changed, as far as the page can tell (the API away).
 */
export type PasswordChangeResult =
  | { status: "saved" }
  | { status: "refused"; fieldErrors: PasswordFieldErrors }
  | { status: "failed" }
  /** No answer came (a timeout, a lost connection): it may have been changed. */
  | { status: "unknown" };
