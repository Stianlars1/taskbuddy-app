"use server";

import { hasLocale } from "next-intl";
import { cookies } from "next/headers";
import { redirect, RedirectType } from "next/navigation";

import { routing } from "@/i18n/routing";
import {
  type AuthAlert,
  type AuthFormState,
  fieldErrorsOf,
  type ForgotPasswordField,
  forgotPasswordSchema,
  type ResetPasswordField,
  resetPasswordSchema,
  scriptField,
} from "@/lib/auth-forms";
import { noticeParam, passwordResetNotice } from "@/lib/sign-in-notice";

import { revokeRefreshToken } from "../api/auth";
import { isApiError } from "../api/errors";
import { requestPasswordReset, resetPassword } from "../api/password";
import { clearSessionCookies, readSession } from "../session/cookies";
import { resetPasswordPath, signInPath } from "../session/paths";
import { clearResetToken, readResetToken } from "./reset-token";

// Anyone can call these with anything, with or without the forms. Neither the
// password nor the token is an argument of its own (`next dev` prints those),
// nor is either ever logged or sent back to the browser.

function textIn(data: FormData, name: string): string {
  const value = data.get(name);
  return typeof value === "string" ? value : "";
}

/** A path of this app in the visitor's language, and in nothing else. */
function pathIn(data: FormData, path: string): string {
  const locale = data.get("locale");
  return `/${hasLocale(routing.locales, locale) ? locale : routing.defaultLocale}${path}`;
}

/** Throws when it ends in a redirect, so not inside a `try`. */
function goTo(data: FormData, path: string): { goTo: string } {
  // A form sent by the browser itself (no JavaScript yet) gets a new page.
  if (data.has(scriptField)) return { goTo: path };
  redirect(path, RedirectType.replace);
}

/** The alert for a call that failed, or the error again when it is not the API's. */
function failureOf(error: unknown): AuthAlert {
  if (!isApiError(error)) throw error;
  // The error names the kind, the status and the network fault: no address,
  // password or token.
  console.error("A password reset call failed.", error);
  return { kind: "unavailable" };
}

/**
 * Asks for a reset link. The answer is the same for every address, known or
 * not, with or without an account: the API's is too, and nothing here looks
 * at the address beyond its form. Only a failure is told apart: no mail is
 * on its way then.
 */
export async function forgotPasswordAction(
  _previous: AuthFormState<ForgotPasswordField>,
  data: FormData,
): Promise<AuthFormState<ForgotPasswordField>> {
  const email = textIn(data, "email");
  const values = { email };
  const parsed = forgotPasswordSchema.safeParse({ email });
  if (!parsed.success) {
    return { fieldErrors: fieldErrorsOf(parsed.error), values };
  }
  try {
    await requestPasswordReset(parsed.data.email);
  } catch (error) {
    return { alert: failureOf(error), values };
  }
  return { done: true, values };
}

/**
 * Ends the session this browser has, if any: the API has ended the account's
 * already, but the cookies may be another account's. Signing out at the API
 * is a courtesy that must not hold up the answer.
 */
async function signOutHere(
  store: Awaited<ReturnType<typeof cookies>>,
): Promise<void> {
  const { refreshToken } = readSession(store);
  if (refreshToken) {
    try {
      await revokeRefreshToken(refreshToken, 3_000);
    } catch (error) {
      if (!isApiError(error)) throw error;
      console.error("Signing out after a password reset failed.", error);
    }
  }
  clearSessionCookies(store);
}

/**
 * Sets a new password with the reset link's token, from its cookie
 * (reset-token.ts). After it, nobody is signed in: the visitor goes to
 * sign-in, which says that the password is changed. A link that does not work
 * (no token, or one the API does not know, has used or let expire) leads back
 * to the reset page, which without a token says so and offers a new link.
 */
export async function resetPasswordAction(
  _previous: AuthFormState<ResetPasswordField>,
  data: FormData,
): Promise<AuthFormState<ResetPasswordField>> {
  const parsed = resetPasswordSchema.safeParse({
    password: textIn(data, "password"),
    repeatPassword: textIn(data, "repeatPassword"),
  });
  if (!parsed.success) return { fieldErrors: fieldErrorsOf(parsed.error) };

  const store = await cookies();
  const token = readResetToken(store);
  const linkFails = () => {
    clearResetToken(store);
    return goTo(data, pathIn(data, resetPasswordPath));
  };
  if (!token) return linkFails();

  try {
    await resetPassword({ token, newPassword: parsed.data.password });
  } catch (error) {
    if (isApiError(error) && error.status === 400) {
      if (error.code === "INVALID_RESET_TOKEN") return linkFails();
      if (error.code === "PASSWORD_UNCHANGED") {
        return { fieldErrors: { password: "passwordUnchanged" } };
      }
    }
    return { alert: failureOf(error) };
  }

  clearResetToken(store);
  await signOutHere(store);
  const query = new URLSearchParams({ [noticeParam]: passwordResetNotice });
  return goTo(data, pathIn(data, `${signInPath}?${query}`));
}
